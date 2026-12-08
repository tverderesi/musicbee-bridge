#import "../LocalAudioMetadata.h"
#include <cstdlib>

static void expect(BOOL condition, NSString *label) {
  if (!condition) {
    NSLog(@"%@", label);
    std::exit(EXIT_FAILURE);
  }
}

static AVMetadataItem *tag(AVMetadataKey key, NSString *value) {
  AVMutableMetadataItem *item = [AVMutableMetadataItem metadataItem];
  item.keySpace = AVMetadataKeySpaceCommon;
  item.key = key;
  item.value = value;
  return item;
}

int main() {
  @autoreleasepool {
    AVMetadataItem *title = tag(AVMetadataCommonKeyTitle, @"  Synthetic track  ");
    AVMetadataItem *artist = tag(AVMetadataCommonKeyArtist, @"Fixture artist");
    AVMetadataItem *album = tag(AVMetadataCommonKeyAlbumName, @"Fixture album");
    expect(MusicBeeScrobbleTags(MusicBeeAVTags(nil, nil)) == nil, @"No tags does not derive user information");
    expect(MusicBeeScrobbleTags(MusicBeeAVTags(@[title], nil)) == nil, @"Title with no artist is not scrobble metadata");
    expect(MusicBeeScrobbleTags(MusicBeeAVTags(@[title, tag(AVMetadataCommonKeyArtist, @" \n")], nil)) == nil, @"Whitespace tag rejected");
    expect(MusicBeeScrobbleTags(MusicBeeAVTags(@[title, artist, album], nil)).count == 3, @"Present album is returned");
    expect([MusicBeeAVTags(@[title, artist], nil)[@"title"] isEqualToString:@"Synthetic track"], @"Tag display values are trimmed");
    AVMutableMetadataItem *genre = [AVMutableMetadataItem metadataItem];
    genre.identifier = AVMetadataIdentifierID3MetadataContentType;
    genre.value = @"Trip-hop";
    AVMutableMetadataItem *track = [AVMutableMetadataItem metadataItem];
    track.identifier = AVMetadataIdentifierID3MetadataTrackNumber;
    track.value = @"03/12";
    NSDictionary *tags = MusicBeeAVTags(@[title, artist], @[genre, track]);
    expect([tags[@"genre"] isEqualToString:@"Trip-hop"], @"Preserve format-specific genre tag");
    expect([tags[@"track"] isEqual:@3], @"Track number uses the actual tag");
    expect([MusicBeeScrobbleTags(tags) count] == 2, @"Last.fm continues receiving only title and artist");
    expect([MusicBeeTrackNumber(@" 2 / 12 ") isEqual:@2], @"Parse track/disc fractions");
    expect(MusicBeeTrackNumber(@"0/12") == nil && MusicBeeTrackNumber(@"2x/12") == nil &&
      MusicBeeTrackNumber(@"12345678") == nil, @"Reject invalid or out-of-range positions");
    expect(MusicBeeCurrentArtwork(@[title, artist]) == nil, @"Missing artwork remains absent");
    expect(MusicBeeArtworkURI([@"not art" dataUsingEncoding:NSUTF8StringEncoding]) == nil, @"Reject corrupt media");
    expect(MusicBeeArtworkURI([NSMutableData dataWithLength:8 * 1024 * 1024 + 1]) == nil, @"Reject oversized artwork");
    NSData *png = [[NSData alloc] initWithBase64EncodedString:@"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v94WAAScAexGYLgjAAAAAElFTkSuQmCC" options:0];
    NSString *uri = MusicBeeArtworkURI(png);
    expect([uri hasPrefix:@"data:image/jpeg;base64,"] && uri.length < 175000, @"Re-encode synthetic PNG as a bounded JPEG");
  }
}
