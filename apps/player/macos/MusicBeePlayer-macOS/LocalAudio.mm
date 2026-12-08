#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <cmath>

@interface LocalAudio : NSObject <RCTBridgeModule, AVAudioPlayerDelegate>
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *files;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *idsByURL;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *titles;
@property(nonatomic, strong) NSMutableArray<NSString *> *fileOrder;
@property(nonatomic, strong) NSMutableArray<NSDictionary *> *saved;
@property(nonatomic, strong) AVAudioPlayer *player;
@property(nonatomic, strong) NSURL *scopedURL;
@property(nonatomic, copy) NSString *currentID;
@property(nonatomic, copy) NSString *status;
@property(nonatomic) float level;
@property(nonatomic) BOOL picking;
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
    _titles = [NSMutableDictionary dictionary];
    _fileOrder = [NSMutableArray array];
    _saved = [NSMutableArray array];
    _status = @"empty";
    _level = 1.0;
    [self restoreLibrary];
  }
  return self;
}

- (void)restoreLibrary {
  NSArray *stored = [NSUserDefaults.standardUserDefaults arrayForKey:@"MusicBeeLocalLibraryV1"];
  for (id storedRow in stored) {
    if (self.fileOrder.count >= 2000) break;
    if (![storedRow isKindOfClass:NSDictionary.class]) continue;
    NSDictionary *row = storedRow;
    NSString *trackID = row[@"id"];
    NSString *title = row[@"title"];
    NSData *bookmark = row[@"bookmark"];
    if (![trackID isKindOfClass:NSString.class] || !trackID.length ||
        ![title isKindOfClass:NSString.class] || !title.length ||
        ![bookmark isKindOfClass:NSData.class] || !bookmark.length || self.files[trackID]) continue;
    BOOL stale = NO;
    NSURL *url = [NSURL URLByResolvingBookmarkData:bookmark options:NSURLBookmarkResolutionWithSecurityScope | NSURLBookmarkResolutionWithoutUI | NSURLBookmarkResolutionWithoutMounting
      relativeToURL:nil bookmarkDataIsStale:&stale error:NULL];
    if (!url.isFileURL || self.idsByURL[url.absoluteString]) continue;
    self.files[trackID] = url;
    self.idsByURL[url.absoluteString] = trackID;
    self.titles[trackID] = title;
    [self.fileOrder addObject:trackID];
    // If a bookmark became stale, regenerate it while holding its read-only scope.
    if (stale) {
      BOOL scoped = [url startAccessingSecurityScopedResource];
      NSData *updated = [url bookmarkDataWithOptions:NSURLBookmarkCreationWithSecurityScope | NSURLBookmarkCreationSecurityScopeAllowOnlyReadAccess
        includingResourceValuesForKeys:nil relativeToURL:nil error:NULL];
      if (scoped) [url stopAccessingSecurityScopedResource];
      if (updated) row = @{@"id": trackID, @"title": title, @"bookmark": updated};
    }
    [self.saved addObject:row];
  }
  [self saveLibrary];
}

- (void)saveLibrary {
  [NSUserDefaults.standardUserDefaults setObject:[self.saved copy] forKey:@"MusicBeeLocalLibraryV1"];
}

- (NSDictionary *)rememberURL:(NSURL *)url {
  if (!url.isFileURL) return nil;
  NSString *key = url.absoluteString;
  NSString *trackID = self.idsByURL[key];
  if (!trackID) {
    if (self.fileOrder.count >= 2000) return nil;
    trackID = NSUUID.UUID.UUIDString;
    NSString *name = url.lastPathComponent.stringByDeletingPathExtension;
    NSString *title = name.length ? name : url.lastPathComponent;
    if (!title.length) return nil;
    self.idsByURL[key] = trackID;
    self.files[trackID] = url;
    self.titles[trackID] = title;
    [self.fileOrder addObject:trackID];
    BOOL scoped = [url startAccessingSecurityScopedResource];
    NSData *bookmark = [url bookmarkDataWithOptions:NSURLBookmarkCreationWithSecurityScope | NSURLBookmarkCreationSecurityScopeAllowOnlyReadAccess
      includingResourceValuesForKeys:nil relativeToURL:nil error:NULL];
    if (scoped) [url stopAccessingSecurityScopedResource];
    // Playback remains eligible this session if the provider cannot create a bookmark.
    if (bookmark) [self.saved addObject:@{@"id": trackID, @"title": title, @"bookmark": bookmark}];
  }
  return @{@"id": trackID, @"title": self.titles[trackID]};
}

RCT_EXPORT_METHOD(library:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSMutableArray *tracks = [NSMutableArray arrayWithCapacity:self.fileOrder.count];
  for (NSString *trackID in self.fileOrder) {
    [tracks addObject:@{@"id": trackID, @"title": self.titles[trackID]}];
  }
  resolve(tracks);
}

// Work only with previously granted file IDs and metadata. Never return a path.
RCT_EXPORT_METHOD(selectionCatalog:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSMutableArray *items = [NSMutableArray array];
  for (NSString *trackID in self.fileOrder) {
    NSURL *url = self.files[trackID];
    if (![url.pathExtension.lowercaseString isEqualToString:@"flac"]) continue;
    BOOL scoped = [url startAccessingSecurityScopedResource];
    id fileSize = nil;
    id regular = nil;
    [url getResourceValue:&fileSize forKey:NSURLFileSizeKey error:NULL];
    [url getResourceValue:&regular forKey:NSURLIsRegularFileKey error:NULL];
    if (scoped) [url stopAccessingSecurityScopedResource];
    if ([regular isKindOfClass:NSNumber.class] && [(NSNumber *)regular boolValue] &&
        [fileSize isKindOfClass:NSNumber.class] && [(NSNumber *)fileSize longLongValue] > 0) {
      [items addObject:@{@"id": trackID, @"title": self.titles[trackID], @"bytes": fileSize}];
    }
  }
  resolve(items);
}

RCT_EXPORT_METHOD(loadPhoneReviews:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  resolve([NSUserDefaults.standardUserDefaults stringForKey:@"MusicBeePhoneReviewsV1"] ?: @"[]");
}

RCT_EXPORT_METHOD(savePhoneReviews:(NSString *)reviews resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (reviews.length > 320000) { reject(@"TOO_LARGE", @"Selection is too large", nil); return; }
  [NSUserDefaults.standardUserDefaults setObject:reviews forKey:@"MusicBeePhoneReviewsV1"];
  resolve(nil);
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
  if (self.picking) { reject(@"PICK_BUSY", @"A file picker is already open", nil); return; }
  self.picking = YES;
  NSOpenPanel *panel = [NSOpenPanel openPanel];
  panel.allowedContentTypes = @[ UTTypeAudio ];
  panel.allowsMultipleSelection = YES;
  panel.canChooseFiles = YES;
  panel.canChooseDirectories = NO;
  [panel beginWithCompletionHandler:^(NSModalResponse response) {
    self.picking = NO;
    NSMutableArray *tracks = [NSMutableArray array];
    if (response == NSModalResponseOK) {
      for (NSURL *url in panel.URLs) {
        NSDictionary *track = [self rememberURL:url];
        if (track) [tracks addObject:track];
      }
    }
    [self saveLibrary];
    resolve(tracks);
  }];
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
  if (!self.player || ![self.player play]) { reject(@"AUDIO_PLAY", @"Audio could not start", nil); return; }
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
