#import "../LocalAudioFolder.h"
#include <cstdlib>

static void expect(BOOL condition, NSString *label) {
  if (!condition) {
    NSLog(@"%@", label);
    std::exit(EXIT_FAILURE);
  }
}

int main() {
  @autoreleasepool {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *fixtures = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    NSURL *music = [fixtures URLByAppendingPathComponent:@"Music" isDirectory:YES];
    NSURL *nested = [music URLByAppendingPathComponent:@"A/B" isDirectory:YES];
    NSURL *outside = [fixtures URLByAppendingPathComponent:@"Outside" isDirectory:YES];
    expect([files createDirectoryAtURL:nested withIntermediateDirectories:YES attributes:nil error:NULL], @"Create nested folder");
    expect([files createDirectoryAtURL:outside withIntermediateDirectories:YES attributes:nil error:NULL], @"Create external folder");
    for (NSURL *url in @[
      [nested URLByAppendingPathComponent:@"also.FLAC"],
      [music URLByAppendingPathComponent:@"song.mp3"],
      [music URLByAppendingPathComponent:@"note.txt"],
      [outside URLByAppendingPathComponent:@"excluded.mp3"]
    ]) expect([NSData.data writeToURL:url atomically:YES], @"Write fixture");
    expect([files createSymbolicLinkAtURL:[music URLByAppendingPathComponent:@"escape"]
      withDestinationURL:outside error:NULL], @"Create escaping symlink");
    BOOL overflow = NO;
    NSArray<NSDictionary *> *rows = MusicBeeScanFolder(music, &overflow);
    expect(!overflow && rows.count == 2, @"Scan only nested audio");
    expect([rows[0][@"folder"] isEqualToString:@"Music/A/B"], @"Preserve display path");
    expect([rows[1][@"order"] isEqualToString:@"song.mp3"], @"Use stable relative ordering");
    expect(MusicBeeURLUnderFolder(music, @[@"A", @"B", @"also.FLAC"]) != nil, @"Resolve legitimate track");
    expect(MusicBeeURLUnderFolder(music, @[@"escape", @"excluded.mp3"]) == nil, @"Reject redirected track");
    expect(MusicBeeURLUnderFolder(music, @[@"..", @"Outside", @"excluded.mp3"]) == nil, @"Reject relative escape");
    expect(MusicBeeScanFolder(outside, &overflow).count == 1, @"External fixture was not found through link");
    [files removeItemAtURL:fixtures error:NULL];
  }
}
