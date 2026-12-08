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
    expect(MusicBeeCurrentTags(nil) == nil, @"No tags does not derive user information");
    expect(MusicBeeCurrentTags(@[title]) == nil, @"Title with no artist is not scrobble metadata");
    expect(MusicBeeCurrentTags(@[title, tag(AVMetadataCommonKeyArtist, @" \n")]) == nil, @"Whitespace tag rejected");
    expect(MusicBeeCurrentTags(@[title, artist, album]).count == 3, @"Present album is returned");
    expect([MusicBeeCurrentTags(@[title, artist])[@"title"] isEqualToString:@"Synthetic track"], @"Tag display values are trimmed");
    expect(MusicBeeCurrentArtwork(@[title, artist]) == nil, @"Missing artwork remains absent");
    expect(MusicBeeArtworkURI([@"not art" dataUsingEncoding:NSUTF8StringEncoding]) == nil, @"Reject corrupt media");
    expect(MusicBeeArtworkURI([NSMutableData dataWithLength:8 * 1024 * 1024 + 1]) == nil, @"Reject oversized artwork");
    NSData *png = [[NSData alloc] initWithBase64EncodedString:@"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v94WAAScAexGYLgjAAAAAElFTkSuQmCC" options:0];
    NSString *uri = MusicBeeArtworkURI(png);
    expect([uri hasPrefix:@"data:image/jpeg;base64,"] && uri.length < 175000, @"Re-encode synthetic PNG as a bounded JPEG");
  }
}
