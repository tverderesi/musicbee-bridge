#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <cmath>

@interface LocalAudio : NSObject <RCTBridgeModule, AVAudioPlayerDelegate, UIDocumentPickerDelegate>
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *files;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *idsByURL;
@property(nonatomic, strong) AVAudioPlayer *player;
@property(nonatomic, strong) NSURL *scopedURL;
@property(nonatomic, copy) NSString *currentID;
@property(nonatomic, copy) NSString *status;
@property(nonatomic) float level;
@property(nonatomic, copy) RCTPromiseResolveBlock pickResolve;
@end

@implementation LocalAudio
RCT_EXPORT_MODULE(MusicBeeLocalAudio)

+ (BOOL)requiresMainQueueSetup { return YES; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (instancetype)init {
  self = [super init];
  if (self) {
    _files = [NSMutableDictionary dictionary];
    _idsByURL = [NSMutableDictionary dictionary];
    _status = @"empty";
    _level = 1.0;
  }
  return self;
}

- (void)dealloc {
  [_player stop];
  [_scopedURL stopAccessingSecurityScopedResource];
}

- (NSDictionary *)state {
  return @{
    @"trackId": self.currentID ?: (id)[NSNull null],
    @"durationMs": @(self.player.duration * 1000.0),
    @"positionMs": @(([self.status isEqualToString:@"ended"] ? self.player.duration : self.player.currentTime) * 1000.0),
    @"status": self.status,
  };
}

RCT_EXPORT_METHOD(pick:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  UIViewController *presenter = RCTPresentedViewController();
  if (self.pickResolve || !presenter) {
    reject(@"PICK_BUSY", @"The file picker is unavailable", nil);
    return;
  }
  self.pickResolve = resolve;
  UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc]
    initForOpeningContentTypes:@[ UTTypeAudio ] asCopy:NO];
  picker.delegate = self;
  picker.allowsMultipleSelection = YES;
  [presenter presentViewController:picker animated:YES completion:nil];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
  RCTPromiseResolveBlock resolve = self.pickResolve;
  self.pickResolve = nil;
  if (resolve) resolve(@[]);
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  RCTPromiseResolveBlock resolve = self.pickResolve;
  self.pickResolve = nil;
  NSMutableArray *tracks = [NSMutableArray array];
  for (NSURL *url in urls) {
    if (!url.isFileURL) continue;
    NSString *key = url.absoluteString;
    NSString *trackID = self.idsByURL[key];
    if (!trackID) {
      if (self.files.count >= 2000) continue;
      trackID = NSUUID.UUID.UUIDString;
      self.idsByURL[key] = trackID;
      self.files[trackID] = url;
    }
    NSString *name = url.lastPathComponent.stringByDeletingPathExtension;
    [tracks addObject:@{@"id": trackID, @"title": name.length ? name : url.lastPathComponent}];
  }
  if (resolve) resolve(tracks);
}

RCT_EXPORT_METHOD(load:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSURL *url = self.files[trackID];
  if (!url) { reject(@"UNKNOWN_TRACK", @"Choose a local file first", nil); return; }
  BOOL scoped = [url startAccessingSecurityScopedResource];
  NSError *error = nil;
  AVAudioPlayer *next = [[AVAudioPlayer alloc] initWithContentsOfURL:url error:&error];
  if (!next || ![next prepareToPlay]) {
    if (scoped) [url stopAccessingSecurityScopedResource];
    reject(@"AUDIO_LOAD", @"This audio file could not be opened", nil);
    return;
  }
  [self.player stop];
  [self.scopedURL stopAccessingSecurityScopedResource];
  self.scopedURL = scoped ? url : nil;
  self.player = next;
  self.player.delegate = self;
  self.player.volume = self.level;
  self.currentID = trackID;
  self.status = @"ready";
  resolve([self state]);
}

RCT_EXPORT_METHOD(play:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  AVAudioSession *session = AVAudioSession.sharedInstance;
  if (!self.player ||
      ![session setCategory:AVAudioSessionCategoryPlayback error:NULL] ||
      ![session setActive:YES error:NULL] ||
      ![self.player play]) { reject(@"AUDIO_PLAY", @"Audio could not start", nil); return; }
  self.status = @"playing";
  resolve([self state]);
}
RCT_EXPORT_METHOD(pause:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self.player pause];
  if (self.player) self.status = @"paused";
  resolve([self state]);
}
RCT_EXPORT_METHOD(seek:(double)ms resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!self.player || !std::isfinite(ms)) { reject(@"AUDIO_SEEK", @"Audio position is unavailable", nil); return; }
  self.player.currentTime = fmax(0.0, fmin(self.player.duration, ms / 1000.0));
  if ([self.status isEqualToString:@"ended"]) self.status = @"paused";
  resolve([self state]);
}
RCT_EXPORT_METHOD(setVolume:(double)value resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!std::isfinite(value)) { reject(@"AUDIO_VOLUME", @"Invalid audio volume", nil); return; }
  self.level = (float)fmax(0.0, fmin(1.0, value));
  self.player.volume = self.level;
  resolve([NSNull null]);
}
RCT_EXPORT_METHOD(snapshot:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  resolve([self state]);
}

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
  if (player == self.player) self.status = flag ? @"ended" : @"error";
}
- (void)audioPlayerDecodeErrorDidOccur:(AVAudioPlayer *)player error:(NSError *)error {
  if (player == self.player) self.status = @"error";
}
@end
