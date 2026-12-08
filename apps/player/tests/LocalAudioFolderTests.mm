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
    NSURL *first = [music URLByAppendingPathComponent:@"A" isDirectory:YES];
    NSURL *nested = [first URLByAppendingPathComponent:@"B" isDirectory:YES];
    NSURL *outside = [fixtures URLByAppendingPathComponent:@"Outside" isDirectory:YES];
    expect([files createDirectoryAtURL:nested withIntermediateDirectories:YES attributes:nil error:NULL], @"Create nested folder");
    expect([files createDirectoryAtURL:outside withIntermediateDirectories:YES attributes:nil error:NULL], @"Create external folder");

    // Synthetic 8kHz, 16-bit mono PCM WAVE with 8 silent samples.
    static const uint8_t wave[] = {
      0x52, 0x49, 0x46, 0x46, 52, 0, 0, 0, 0x57, 0x41, 0x56, 0x45,
      0x66, 0x6d, 0x74, 0x20, 16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0,
      0x80, 0x3e, 0, 0, 2, 0, 16, 0, 0x64, 0x61, 0x74, 0x61, 16, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    };
    NSData *audio = [NSData dataWithBytes:wave length:sizeof(wave)];
    for (NSURL *url in @[
      [nested URLByAppendingPathComponent:@"also.WAV"],
      [music URLByAppendingPathComponent:@"song.wav"],
      [outside URLByAppendingPathComponent:@"excluded.wav"]
    ]) expect([audio writeToURL:url atomically:YES], @"Write WAVE fixture");
    expect([@"not audio" writeToURL:[music URLByAppendingPathComponent:@"note.txt"] atomically:YES
      encoding:NSUTF8StringEncoding error:NULL], @"Write text fixture");
    NSURL *escape = [music URLByAppendingPathComponent:@"escape" isDirectory:NO];
    expect([files createSymbolicLinkAtURL:escape withDestinationURL:outside error:NULL], @"Create escaping symlink");
    NSURL *alias = [fixtures URLByAppendingPathComponent:@"alias" isDirectory:NO];
    expect([files createSymbolicLinkAtURL:alias withDestinationURL:music error:NULL], @"Create aliased fixture root");

    BOOL overflow = NO;
    NSArray<NSDictionary *> *rows = MusicBeeScanFolder(music, &overflow);
    expect(!overflow && rows.count == 2, [NSString stringWithFormat:
      @"Scan only nested audio (nil=%d, overflow=%d, names=%@)", rows == nil, overflow, [rows valueForKey:@"order"]]);
    expect([rows[0][@"folder"] isEqualToString:@"Music/A/B"], @"Preserve display path");
    expect([rows[1][@"order"] isEqualToString:@"song.wav"], @"Use stable relative ordering");
    expect(MusicBeeURLUnderFolder(music, @[@"A", @"B", @"also.WAV"]) != nil, @"Resolve legitimate track");
    expect(MusicBeeURLUnderFolder(music, @[@"escape", @"excluded.wav"]) == nil, @"Reject redirected track");
    expect(MusicBeeURLUnderFolder(music, @[@"..", @"Outside", @"excluded.wav"]) == nil, @"Reject relative escape");
    expect(MusicBeeScanFolder(alias, &overflow) == nil, @"Reject symlink as the selected root");
    expect(MusicBeeURLUnderFolder(alias, @[@"song.wav"]) == nil, @"Reject symlink when reopening root");
    expect(MusicBeeScanFolder(outside, &overflow).count == 1, @"External fixture was not found through link");
    NSURL *canonical = music.URLByResolvingSymlinksInPath;
    expect([[MusicBeeScanFolder(canonical, &overflow) valueForKey:@"order"] isEqualToArray:[rows valueForKey:@"order"]],
      @"Platform ancestor normalization does not affect traversal");
    [files removeItemAtURL:fixtures error:NULL];
  }
}
