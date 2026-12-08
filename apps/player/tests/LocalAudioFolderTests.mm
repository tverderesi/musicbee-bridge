#import "../LocalAudioRead.h"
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
    NSArray<NSString *> *track = @[@"A", @"B", @"also.WAV"];
    NSURL *lyricsURL = [nested URLByAppendingPathComponent:@"also.lrc"];
    NSString *lyrics = @"[00:01.00]Música";
    expect([lyrics writeToURL:lyricsURL atomically:YES encoding:NSUTF8StringEncoding error:NULL], @"Write UTF-8 LRC");
    expect([MusicBeeReadLrc(music, track) isEqualToString:lyrics], @"Read the exact adjacent sidecar");
    expect(MusicBeeReadLrc(music, @[@"song.wav"]) == nil, @"Ignore a sidecar with a different basename");
    expect(MusicBeeReadLrc(nil, track) == nil, @"File-only import never opens siblings");
    expect(MusicBeeReadLrc(music, @[@"..", @"Outside", @"excluded.wav"]) == nil, @"Reject escaping LRC path");
    NSURL *externalLyrics = [outside URLByAppendingPathComponent:@"excluded.lrc"];
    expect([lyrics writeToURL:externalLyrics atomically:YES encoding:NSUTF8StringEncoding error:NULL], @"Write external fixture");
    expect(MusicBeeReadLrc(music, @[@"escape", @"excluded.wav"]) == nil, @"Reject symlink parent");
    expect([files removeItemAtURL:lyricsURL error:NULL], @"Replace synthetic LRC");
    expect([files createSymbolicLinkAtURL:lyricsURL withDestinationURL:externalLyrics error:NULL], @"Create symlink sidecar");
    expect(MusicBeeReadLrc(music, track) == nil, @"Reject symlink LRC even inside an approved folder");
    expect([files removeItemAtURL:lyricsURL error:NULL], @"Remove synthetic LRC link");
    expect([[NSMutableData dataWithLength:MusicBeeLyricsLimit + 1] writeToURL:lyricsURL atomically:YES], @"Write oversized LRC fixture");
    expect(MusicBeeReadLrc(music, track) == nil, @"Reject oversized LRC");
    const uint8_t malformed[] = {0xc3, 0x28};
    expect([[NSData dataWithBytes:malformed length:sizeof(malformed)] writeToURL:lyricsURL atomically:YES], @"Write invalid UTF-8 fixture");
    expect(MusicBeeReadLrc(music, track) == nil, @"Reject invalid UTF-8 sidecar");
    [files removeItemAtURL:fixtures error:NULL];
  }
}
