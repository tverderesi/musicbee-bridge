#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <cmath>
#import "../../LocalAudioFolder.h"
#import "../../LocalAudioMetadata.h"

@interface LocalAudio : NSObject <RCTBridgeModule, AVAudioPlayerDelegate, UIDocumentPickerDelegate>
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *files;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *idsByURL;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *titles;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *folders;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *scopes;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSArray *> *relativePaths;
@property(nonatomic, strong) NSMutableArray<NSString *> *fileOrder;
@property(nonatomic, strong) NSMutableArray<NSDictionary *> *saved;
@property(nonatomic, strong) AVAudioPlayer *player;
@property(nonatomic, strong) AVURLAsset *currentMetadataAsset;
@property(nonatomic, strong) NSURL *scopedURL;
@property(nonatomic, copy) NSString *currentID;
@property(nonatomic, copy) NSString *status;
@property(nonatomic) float level;
@property(nonatomic) float playbackRate;
@property(nonatomic, copy) RCTPromiseResolveBlock pickResolve;
@property(nonatomic, copy) RCTPromiseRejectBlock pickReject;
@property(nonatomic) BOOL pickingFolder;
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
    _folders = [NSMutableDictionary dictionary];
    _scopes = [NSMutableDictionary dictionary];
    _relativePaths = [NSMutableDictionary dictionary];
    _fileOrder = [NSMutableArray array];
    _saved = [NSMutableArray array];
    _status = @"empty";
    _level = 1.0;
    _playbackRate = 1.0;
    [self restoreLibrary];
  }
  return self;
}

- (void)restoreLibrary {
  NSArray *stored = [NSUserDefaults.standardUserDefaults arrayForKey:@"MusicBeeLocalLibraryV1"];
  NSMutableDictionary<NSData *, NSURL *> *roots = [NSMutableDictionary dictionary];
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
    NSArray *relative = row[@"relative"];
    NSURL *root = relative ? roots[bookmark] : nil;
    NSURL *url = nil;
    if (!root) {
      url = [NSURL URLByResolvingBookmarkData:bookmark options:0
        relativeToURL:nil bookmarkDataIsStale:&stale error:NULL];
      if (relative && url.isFileURL) {
        root = url;
        roots[bookmark] = root;
      }
    }
    if (relative) {
      BOOL scoped = [root startAccessingSecurityScopedResource];
      url = root ? MusicBeeURLUnderFolder(root, relative) : nil;
      if (scoped) [root stopAccessingSecurityScopedResource];
    }
    if (!url.isFileURL || self.idsByURL[url.absoluteString]) continue;
    self.files[trackID] = url;
    self.idsByURL[url.absoluteString] = trackID;
    self.titles[trackID] = title;
    NSString *folder = row[@"folder"];
    if ([folder isKindOfClass:NSString.class] && folder.length) self.folders[trackID] = folder;
    if (root) {
      self.scopes[trackID] = root;
      self.relativePaths[trackID] = relative;
    }
    [self.fileOrder addObject:trackID];
    // If a bookmark became stale, regenerate it while holding its read-only scope.
    if (stale && !relative) {
      BOOL scoped = [url startAccessingSecurityScopedResource];
      NSData *updated = [url bookmarkDataWithOptions:0
        includingResourceValuesForKeys:nil relativeToURL:nil error:NULL];
      if (scoped) [url stopAccessingSecurityScopedResource];
      if (updated) {
        NSMutableDictionary *updatedRow = [row mutableCopy];
        updatedRow[@"bookmark"] = updated;
        row = updatedRow;
      }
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
    NSData *bookmark = [url bookmarkDataWithOptions:0
      includingResourceValuesForKeys:nil relativeToURL:nil error:NULL];
    if (scoped) [url stopAccessingSecurityScopedResource];
    // Playback remains eligible this session if the provider cannot create a bookmark.
    if (bookmark) [self.saved addObject:@{@"id": trackID, @"title": title, @"bookmark": bookmark}];
  }
  return [self trackPayload:trackID];
}

- (NSDictionary *)trackPayload:(NSString *)trackID {
  NSMutableDictionary *payload = [@{@"id": trackID, @"title": self.titles[trackID]} mutableCopy];
  if (self.folders[trackID]) payload[@"folder"] = self.folders[trackID];
  return payload;
}

- (void)importFolder:(NSURL *)root resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  const BOOL scoped = [root startAccessingSecurityScopedResource];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    BOOL overflow = NO;
    NSArray<NSDictionary *> *rows = MusicBeeScanFolder(root, &overflow);
    NSData *rootBookmark = rows.count ? [root bookmarkDataWithOptions:0
      includingResourceValuesForKeys:nil relativeToURL:nil error:NULL] : nil;
    if (scoped) [root stopAccessingSecurityScopedResource];
    dispatch_async(dispatch_get_main_queue(), ^{
      self.pickResolve = nil; self.pickReject = nil;
      if (!rows) { reject(overflow ? @"FOLDER_LIMIT" : @"FOLDER_ACCESS", @"The selected folder could not be imported", nil); return; }
      NSUInteger additional = 0;
      for (NSDictionary *row in rows) {
        NSURL *url = row[@"url"];
        if (!self.idsByURL[url.absoluteString]) additional++;
      }
      if (self.fileOrder.count + additional > 2000) { reject(@"FOLDER_LIMIT", @"This folder exceeds the local library limit", nil); return; }
      NSMutableArray *tracks = [NSMutableArray array];
      for (NSDictionary *row in rows) {
        NSURL *url = row[@"url"];
        NSString *trackID = self.idsByURL[url.absoluteString];
        NSString *folder = row[@"folder"];
        if (!trackID) {
          trackID = NSUUID.UUID.UUIDString;
          NSString *name = url.lastPathComponent.stringByDeletingPathExtension;
          self.titles[trackID] = name.length ? name : url.lastPathComponent;
          self.files[trackID] = url;
          self.idsByURL[url.absoluteString] = trackID;
          [self.fileOrder addObject:trackID];
        }
        if (!self.folders[trackID]) self.folders[trackID] = folder;
        NSUInteger savedIndex = [self.saved indexOfObjectPassingTest:^BOOL(NSDictionary *stored, NSUInteger, BOOL *) {
          return [stored[@"id"] isEqualToString:trackID];
        }];
        // A track may have been imported as a single file before its folder was granted.
        if (!self.scopes[trackID] || savedIndex == NSNotFound) {
          self.scopes[trackID] = root;
          self.relativePaths[trackID] = row[@"relative"];
        }
        if (rootBookmark && (savedIndex == NSNotFound || !self.saved[savedIndex][@"relative"])) {
          NSDictionary *folderRow = @{@"id": trackID, @"title": self.titles[trackID],
            @"bookmark": rootBookmark, @"relative": row[@"relative"], @"folder": self.folders[trackID]};
          if (savedIndex == NSNotFound) [self.saved addObject:folderRow];
          else self.saved[savedIndex] = folderRow;
          self.scopes[trackID] = root;
          self.relativePaths[trackID] = row[@"relative"];
        } else if (savedIndex != NSNotFound && !self.saved[savedIndex][@"folder"]) {
          NSMutableDictionary *savedRow = [self.saved[savedIndex] mutableCopy];
          savedRow[@"folder"] = self.folders[trackID];
          self.saved[savedIndex] = savedRow;
        }
        [tracks addObject:[self trackPayload:trackID]];
      }
      [self saveLibrary];
      resolve(tracks);
    });
  });
}

RCT_EXPORT_METHOD(library:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSMutableArray *tracks = [NSMutableArray arrayWithCapacity:self.fileOrder.count];
  for (NSString *trackID in self.fileOrder) {
    [tracks addObject:[self trackPayload:trackID]];
  }
  resolve(tracks);
}

// Work only with previously granted file IDs and metadata. Never return a path.
RCT_EXPORT_METHOD(selectionCatalog:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSMutableArray *items = [NSMutableArray array];
  for (NSString *trackID in self.fileOrder) {
    NSURL *url = self.files[trackID];
    if (![url.pathExtension.lowercaseString isEqualToString:@"flac"]) continue;
    NSURL *root = self.scopes[trackID];
    NSURL *scope = root ?: url;
    BOOL scoped = [scope startAccessingSecurityScopedResource];
    if (root) url = MusicBeeURLUnderFolder(root, self.relativePaths[trackID]);
    id fileSize = nil;
    id regular = nil;
    [url getResourceValue:&fileSize forKey:NSURLFileSizeKey error:NULL];
    [url getResourceValue:&regular forKey:NSURLIsRegularFileKey error:NULL];
    if (scoped) [scope stopAccessingSecurityScopedResource];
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

RCT_EXPORT_METHOD(loadLibraryPreferences:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  resolve([NSUserDefaults.standardUserDefaults stringForKey:@"MusicBeeLibraryPreferencesV1"] ?: @"{\"favorites\":[],\"playlists\":[]}");
}

RCT_EXPORT_METHOD(saveLibraryPreferences:(NSString *)json resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (json.length > 320000) { reject(@"TOO_LARGE", @"Library preferences are too large", nil); return; }
  [NSUserDefaults.standardUserDefaults setObject:json forKey:@"MusicBeeLibraryPreferencesV1"];
  resolve(nil);
}

- (void)dealloc {
  [_currentMetadataAsset cancelLoading];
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

- (void)openPickerForFolder:(BOOL)folder resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  UIViewController *presenter = RCTPresentedViewController();
  if (self.pickResolve || !presenter) {
    reject(@"PICK_BUSY", @"The file picker is unavailable", nil);
    return;
  }
  self.pickResolve = resolve;
  self.pickReject = reject;
  self.pickingFolder = folder;
  UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc]
    initForOpeningContentTypes:folder ? @[ UTTypeFolder ] : @[ UTTypeAudio ] asCopy:NO];
  picker.delegate = self;
  picker.allowsMultipleSelection = !folder;
  [presenter presentViewController:picker animated:YES completion:nil];
}

RCT_EXPORT_METHOD(pick:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self openPickerForFolder:NO resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(pickFolder:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self openPickerForFolder:YES resolve:resolve reject:reject];
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
  RCTPromiseResolveBlock resolve = self.pickResolve;
  self.pickResolve = nil;
  self.pickReject = nil;
  if (resolve) resolve(self.pickingFolder ? nil : @[]);
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  RCTPromiseResolveBlock resolve = self.pickResolve;
  if (!resolve) return;
  if (self.pickingFolder && urls.firstObject) {
    [self importFolder:urls.firstObject resolve:resolve reject:self.pickReject];
    return;
  }
  self.pickResolve = nil;
  self.pickReject = nil;
  NSMutableArray *tracks = [NSMutableArray array];
  for (NSURL *url in urls) {
    NSDictionary *track = [self rememberURL:url];
    if (track) [tracks addObject:track];
  }
  [self saveLibrary];
  if (resolve) resolve(tracks);
}

RCT_EXPORT_METHOD(load:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSURL *url = self.files[trackID];
  if (!url) { reject(@"UNKNOWN_TRACK", @"Choose a local file first", nil); return; }
  NSURL *root = self.scopes[trackID];
  NSURL *scope = root ?: url;
  BOOL scoped = [scope startAccessingSecurityScopedResource];
  if (root) url = MusicBeeURLUnderFolder(root, self.relativePaths[trackID]);
  if (!url) {
    if (scoped) [scope stopAccessingSecurityScopedResource];
    reject(@"AUDIO_LOAD", @"This audio file could not be opened", nil);
    return;
  }
  NSError *error = nil;
  AVAudioPlayer *next = [[AVAudioPlayer alloc] initWithContentsOfURL:url error:&error];
  next.enableRate = YES;
  next.rate = self.playbackRate;
  if (!next || ![next prepareToPlay]) {
    if (scoped) [scope stopAccessingSecurityScopedResource];
    reject(@"AUDIO_LOAD", @"This audio file could not be opened", nil);
    return;
  }
  [self.currentMetadataAsset cancelLoading];
  self.currentMetadataAsset = nil;
  [self.player stop];
  [self.scopedURL stopAccessingSecurityScopedResource];
  self.scopedURL = scoped ? scope : nil;
  self.player = next;
  self.player.delegate = self;
  self.player.volume = self.level;
  self.currentID = trackID;
  self.status = @"ready";
  resolve([self state]);
}

- (void)readMetadataForTrack:(NSString *)trackID kind:(MusicBeeMetadataKind)kind resolve:(RCTPromiseResolveBlock)resolve {
  AVAudioPlayer *player = self.player;
  if (!player || ![self.currentID isEqualToString:trackID]) { resolve(nil); return; }

  // Hold a separate read scope until completion even if playback switches tracks.
  NSURL *root = self.scopes[trackID];
  NSArray<NSString *> *relative = self.relativePaths[trackID];
  NSURL *scope = root ?: self.files[trackID];
  BOOL scoped = [scope startAccessingSecurityScopedResource];
  NSURL *url = root ? MusicBeeURLUnderFolder(root, relative) : self.files[trackID];
  if (!url.isFileURL) {
    if (scoped) [scope stopAccessingSecurityScopedResource];
    resolve(nil);
    return;
  }
  void (^finish)(id) = ^(id value) {
    if (scoped) [scope stopAccessingSecurityScopedResource];
    dispatch_async(dispatch_get_main_queue(), ^{
      resolve(self.player == player && [self.currentID isEqualToString:trackID] ? value : nil);
    });
  };
  AVURLAsset *asset = self.currentMetadataAsset;
  if (!asset) {
    asset = [AVURLAsset URLAssetWithURL:url options:nil];
    self.currentMetadataAsset = asset;
  }
  NSArray<NSString *> *keys = kind == MusicBeeMetadataArtwork ? @[@"commonMetadata"] : @[@"commonMetadata", @"metadata"];
  void (^readAppleTags)(void) = ^{
    [asset loadValuesAsynchronouslyForKeys:keys completionHandler:^{
      NSArray<AVMetadataItem *> *common = [asset statusOfValueForKey:@"commonMetadata" error:NULL] == AVKeyValueStatusLoaded
        ? asset.commonMetadata : nil;
      if (kind == MusicBeeMetadataArtwork) { finish(MusicBeeCurrentArtwork(common)); return; }
      NSArray<AVMetadataItem *> *items = [asset statusOfValueForKey:@"metadata" error:NULL] == AVKeyValueStatusLoaded
        ? asset.metadata : nil;
      NSDictionary *tags = MusicBeeAVTags(common, items);
      finish(kind == MusicBeeMetadataScrobble ? MusicBeeScrobbleTags(tags) : tags);
    }];
  };
  if (kind != MusicBeeMetadataArtwork && [url.pathExtension.lowercaseString isEqualToString:@"flac"]) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      NSDictionary *tags = MusicBeeFlacTags(url, root, relative);
      NSDictionary *result = kind == MusicBeeMetadataScrobble ? MusicBeeScrobbleTags(tags) : tags;
      // Retain AVFoundation support for unusual FLAC containers and tags.
      if (result) { finish(result); return; }
      dispatch_async(dispatch_get_main_queue(), ^{
        if (self.player == player && [self.currentID isEqualToString:trackID]) readAppleTags();
        else finish(nil);
      });
    });
  } else {
    readAppleTags();
  }
}

RCT_EXPORT_METHOD(readCurrentTrackTags:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self readMetadataForTrack:trackID kind:MusicBeeMetadataScrobble resolve:resolve];
}

RCT_EXPORT_METHOD(readTrackMetadata:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self readMetadataForTrack:trackID kind:MusicBeeMetadataDisplay resolve:resolve];
}

RCT_EXPORT_METHOD(readTrackArtwork:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self readMetadataForTrack:trackID kind:MusicBeeMetadataArtwork resolve:resolve];
}

RCT_EXPORT_METHOD(readTrackLyrics:(NSString *)trackID resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  AVAudioPlayer *player = self.player;
  NSURL *root = self.scopes[trackID];
  NSArray<NSString *> *relative = self.relativePaths[trackID];
  if (!player || ![self.currentID isEqualToString:trackID] || !root || !relative.count) { resolve(nil); return; }
  const BOOL scoped = [root startAccessingSecurityScopedResource];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSString *lyrics = MusicBeeReadLrc(root, relative);
    if (scoped) [root stopAccessingSecurityScopedResource];
    dispatch_async(dispatch_get_main_queue(), ^{
      resolve(self.player == player && [self.currentID isEqualToString:trackID] ? lyrics : nil);
    });
  });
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
RCT_EXPORT_METHOD(setPlaybackRate:(double)value resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!std::isfinite(value) || value < 0.5 || value > 2.0) {
    reject(@"AUDIO_RATE", @"Invalid playback speed", nil); return;
  }
  self.playbackRate = (float)value;
  self.player.rate = self.playbackRate;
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
