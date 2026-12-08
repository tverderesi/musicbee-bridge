// Shared Apple bridge metadata. Never infer tags from paths or send original artwork bytes.
#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSString *MusicBeeTaggedString(NSArray<AVMetadataItem *> *items, AVMetadataKey key) {
  if (!items.count) return nil;
  auto values = [AVMetadataItem metadataItemsFromArray:items withKey:key keySpace:AVMetadataKeySpaceCommon];
  for (AVMetadataItem *item in values) {
    NSString *value = [item.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (value.length && value.length <= 512 &&
        [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound) return value;
  }
  return nil;
}

static NSDictionary<NSString *, NSString *> *MusicBeeCurrentTags(NSArray<AVMetadataItem *> *items) {
  NSString *title = MusicBeeTaggedString(items, AVMetadataCommonKeyTitle);
  NSString *artist = MusicBeeTaggedString(items, AVMetadataCommonKeyArtist);
  if (!title || !artist) return nil;
  NSString *album = MusicBeeTaggedString(items, AVMetadataCommonKeyAlbumName);
  return album ? @{@"title": title, @"artist": artist, @"album": album} : @{@"title": title, @"artist": artist};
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
