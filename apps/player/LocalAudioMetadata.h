// Shared Apple bridge metadata. Never infer tags from paths or send original artwork bytes.
#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import "LocalAudioRead.h"
#include "LocalFlacVorbis.h"
#include <cmath>

typedef NS_ENUM(NSUInteger, MusicBeeMetadataKind) {
  MusicBeeMetadataScrobble,
  MusicBeeMetadataDisplay,
  MusicBeeMetadataArtwork,
};

static NSString *MusicBeeCleanTag(NSString *raw) {
  NSString *value = [raw stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  return value.length && value.length <= 512 &&
    [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound ? value : nil;
}

static NSString *MusicBeeTaggedString(NSArray<AVMetadataItem *> *items, AVMetadataKey key) {
  if (!items.count) return nil;
  auto values = [AVMetadataItem metadataItemsFromArray:items withKey:key keySpace:AVMetadataKeySpaceCommon];
  for (AVMetadataItem *item in values) {
    NSString *value = MusicBeeCleanTag(item.stringValue);
    if (value) return value;
  }
  return nil;
}

static NSString *MusicBeeNamedAVTag(NSArray<AVMetadataItem *> *items, NSArray<AVMetadataIdentifier> *ids) {
  if (!items.count) return nil;
  for (AVMetadataIdentifier identifier in ids) {
    for (AVMetadataItem *item in [AVMetadataItem metadataItemsFromArray:items filteredByIdentifier:identifier]) {
      NSString *value = MusicBeeCleanTag(item.stringValue);
      if (value) return value;
    }
  }
  return nil;
}

static NSNumber *MusicBeeTrackNumber(NSString *raw) {
  NSString *text = MusicBeeCleanTag(raw);
  if (!text.length || text.length > 31) return nil;
  NSArray<NSString *> *parts = [text componentsSeparatedByString:@"/"];
  if (parts.count > 2) return nil;
  NSUInteger track = 0;
  for (NSUInteger i = 0; i < parts.count; ++i) {
    NSString *part = [parts[i] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
    if (!part.length) return nil;
    NSUInteger number = 0;
    for (NSUInteger j = 0; j < part.length; ++j) {
      unichar c = [part characterAtIndex:j];
      if (c < '0' || c > '9') return nil;
      number = number * 10 + c - '0';
      if (number > 65535) return nil;
    }
    if (i == 0) track = number;
  }
  return track ? @(track) : nil;
}

static NSNumber *MusicBeeNamedAVNumber(NSArray<AVMetadataItem *> *items, NSArray<AVMetadataIdentifier> *ids) {
  if (!items.count) return nil;
  for (AVMetadataIdentifier identifier in ids) {
    BOOL itunes = [identifier isEqualToString:AVMetadataIdentifieriTunesMetadataTrackNumber] ||
      [identifier isEqualToString:AVMetadataIdentifieriTunesMetadataDiscNumber];
    for (AVMetadataItem *item in [AVMetadataItem metadataItemsFromArray:items filteredByIdentifier:identifier]) {
      NSNumber *text = MusicBeeTrackNumber(item.stringValue);
      if (text) return text;
      double number = item.numberValue.doubleValue;
      if (number >= 1 && number <= 65535 && std::floor(number) == number) return @((NSUInteger)number);
      if (!itunes) continue;
      // Apple media containers can expose these two atom payloads as binary instead.
      NSData *data = item.dataValue;
      if (data.length == 6 || data.length == 8) {
        auto bytes = static_cast<const uint8_t *>(data.bytes);
        unsigned current = unsigned(bytes[2]) << 8 | unsigned(bytes[3]);
        if (!bytes[0] && !bytes[1] && current) return @(current);
      }
    }
  }
  return nil;
}

static NSDictionary *MusicBeeAVTags(NSArray<AVMetadataItem *> *common, NSArray<AVMetadataItem *> *items) {
  NSMutableDictionary *tags = [NSMutableDictionary dictionary];
  tags[@"title"] = MusicBeeTaggedString(common, AVMetadataCommonKeyTitle) ?:
    MusicBeeNamedAVTag(items, @[AVMetadataIdentifierID3MetadataTitleDescription, AVMetadataIdentifieriTunesMetadataSongName]);
  tags[@"artist"] = MusicBeeTaggedString(common, AVMetadataCommonKeyArtist) ?:
    MusicBeeNamedAVTag(items, @[AVMetadataIdentifieriTunesMetadataArtist, AVMetadataIdentifierQuickTimeMetadataArtist]);
  tags[@"album"] = MusicBeeTaggedString(common, AVMetadataCommonKeyAlbumName) ?:
    MusicBeeNamedAVTag(items, @[AVMetadataIdentifierID3MetadataAlbumTitle, AVMetadataIdentifieriTunesMetadataAlbum]);
  tags[@"albumArtist"] = MusicBeeNamedAVTag(items,
    @[AVMetadataIdentifieriTunesMetadataAlbumArtist, AVMetadataIdentifierID3MetadataBand]);
  tags[@"genre"] = MusicBeeNamedAVTag(items,
    @[AVMetadataIdentifieriTunesMetadataUserGenre, AVMetadataIdentifierID3MetadataContentType, AVMetadataIdentifierQuickTimeMetadataGenre]);
  tags[@"composer"] = MusicBeeNamedAVTag(items, @[AVMetadataIdentifieriTunesMetadataComposer, AVMetadataIdentifierID3MetadataComposer]);
  tags[@"track"] = MusicBeeNamedAVNumber(items, @[AVMetadataIdentifieriTunesMetadataTrackNumber, AVMetadataIdentifierID3MetadataTrackNumber]);
  tags[@"disc"] = MusicBeeNamedAVNumber(items, @[AVMetadataIdentifieriTunesMetadataDiscNumber, AVMetadataIdentifierID3MetadataPartOfASet]);
  return tags.count ? tags : nil;
}

static NSDictionary *MusicBeeFlacTags(NSURL *url, NSURL *root, NSArray<NSString *> *relative) {
  if (!url.isFileURL || ![url.pathExtension.lowercaseString isEqualToString:@"flac"]) return nil;
  int fd = root ? MusicBeeOpenAuthorizedFolderFile(root, relative) :
    MusicBeeRegularFD(open(url.path.fileSystemRepresentation, MusicBeeReadFlags));
  if (fd < 0) return nil;
  auto comments = pocket_hifi::readFlacVorbisComments([fd](std::size_t offset, uint8_t *bytes, std::size_t length) {
    return MusicBeeReadExactlyAt(fd, offset, bytes, length);
  });
  close(fd);
  NSDictionary *keys = @{
    @"TITLE": @"title", @"ARTIST": @"artist", @"ALBUM": @"album",
    @"ALBUMARTIST": @"albumArtist", @"ALBUM ARTIST": @"albumArtist", @"GENRE": @"genre",
    @"COMPOSER": @"composer", @"TRACKNUMBER": @"track", @"DISCNUMBER": @"disc",
  };
  NSMutableDictionary *tags = [NSMutableDictionary dictionary];
  for (const auto &comment : comments) {
    NSString *tag = [[NSString alloc] initWithBytes:comment.first.data() length:comment.first.size() encoding:NSUTF8StringEncoding];
    NSString *key = tag ? keys[tag] : nil;
    if (!key || tags[key]) continue;
    NSString *value = [[NSString alloc] initWithBytes:comment.second.data() length:comment.second.size() encoding:NSUTF8StringEncoding];
    if ([key isEqualToString:@"track"] || [key isEqualToString:@"disc"]) tags[key] = MusicBeeTrackNumber(value);
    else tags[key] = MusicBeeCleanTag(value);
  }
  return tags.count ? tags : nil;
}

// Last.fm must never report an inferred filename or a record without its actual artist.
static NSDictionary *MusicBeeScrobbleTags(NSDictionary *tags) {
  if (!tags[@"title"] || !tags[@"artist"]) return nil;
  return tags[@"album"] ? @{@"title": tags[@"title"], @"artist": tags[@"artist"], @"album": tags[@"album"]} :
    @{@"title": tags[@"title"], @"artist": tags[@"artist"]};
}

static NSString *MusicBeeArtworkURI(NSData *bytes) {
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) return nil;
  NSDictionary *unbuffered = @{(__bridge NSString *)kCGImageSourceShouldCache: @NO};
  CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)bytes, (__bridge CFDictionaryRef)unbuffered);
  if (!source) return nil;
  CFStringRef format = CGImageSourceGetType(source);
  BOOL usableType = format && (CFEqual(format, (__bridge CFStringRef)UTTypeJPEG.identifier) ||
    CFEqual(format, (__bridge CFStringRef)UTTypePNG.identifier));
  CGImageRef thumbnail = nullptr;
  if (usableType && CGImageSourceGetCount(source) == 1) {
    NSDictionary *properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, nullptr));
    NSUInteger width = [properties[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue];
    NSUInteger height = [properties[(__bridge NSString *)kCGImagePropertyPixelHeight] unsignedIntegerValue];
    if (width > 0 && height > 0 && width <= 6000 && height <= 6000 && width * height <= 24000000) {
      NSDictionary *options = @{
        (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
        (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
        (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @384,
      };
      thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)options);
    }
  }
  CFRelease(source);
  if (!thumbnail) return nil;
  NSMutableData *encoded = [NSMutableData data];
  CGImageDestinationRef destination = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)encoded,
    (__bridge CFStringRef)UTTypeJPEG.identifier, 1, nullptr);
  if (!destination) { CGImageRelease(thumbnail); return nil; }
  NSDictionary *options = @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @0.75};
  CGImageDestinationAddImage(destination, thumbnail, (__bridge CFDictionaryRef)options);
  BOOL completed = CGImageDestinationFinalize(destination);
  CFRelease(destination);
  CGImageRelease(thumbnail);
  if (!completed || !encoded.length || encoded.length > 128 * 1024) return nil;
  return [@"data:image/jpeg;base64," stringByAppendingString:[encoded base64EncodedStringWithOptions:0]];
}

static NSString *MusicBeeCurrentArtwork(NSArray<AVMetadataItem *> *items) {
  if (!items.count) return nil;
  auto artwork = [AVMetadataItem metadataItemsFromArray:items withKey:AVMetadataCommonKeyArtwork keySpace:AVMetadataKeySpaceCommon];
  // Many sources include multiple images; only the first embedded image is considered.
  return MusicBeeArtworkURI(artwork.firstObject.dataValue);
}
