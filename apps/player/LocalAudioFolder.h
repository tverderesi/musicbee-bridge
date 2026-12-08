// Shared native folder importer. All paths stay in the native bridge; the UI receives display names.
#import <Foundation/Foundation.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static BOOL MusicBeeFolderSegment(NSString *segment) {
  if (![segment isKindOfClass:NSString.class] ||
      ![segment stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length ||
      [segment isEqualToString:@"."] || [segment isEqualToString:@".."]) return NO;
  if ([segment containsString:@"/"] || [segment containsString:@"\\"]) return NO;
  return [segment rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound;
}

// Recheck ancestors at point of use; a pulled/moved provider file may have become a link.
static NSURL *MusicBeeURLUnderFolder(NSURL *root, NSArray *segments) {
  if (![segments isKindOfClass:NSArray.class] || !segments.count) return nil;
  NSURL *point = root;
  for (NSUInteger index = 0; index < segments.count; index++) {
    NSString *part = segments[index];
    if (!MusicBeeFolderSegment(part)) return nil;
    BOOL leaf = index + 1 == segments.count;
    point = [point URLByAppendingPathComponent:part isDirectory:!leaf];
    NSDictionary *values = [point resourceValuesForKeys:@[
      NSURLIsSymbolicLinkKey, NSURLIsDirectoryKey, NSURLIsRegularFileKey
    ] error:NULL];
    if (!values || [values[NSURLIsSymbolicLinkKey] boolValue] ||
        ![values[leaf ? NSURLIsRegularFileKey : NSURLIsDirectoryKey] boolValue]) return nil;
  }
  return point;
}

// Return no rows if the selected provider fails or exceeds the configured scan bound.
static NSArray<NSDictionary *> *MusicBeeScanFolder(NSURL *root, BOOL *overflow) {
  if (!root.isFileURL || !MusicBeeFolderSegment(root.lastPathComponent)) return nil;
  NSArray *keys = @[NSURLIsSymbolicLinkKey, NSURLIsDirectoryKey, NSURLIsRegularFileKey, NSURLIsPackageKey];
  NSDictionary *rootInfo = [root resourceValuesForKeys:keys error:NULL];
  if (![rootInfo[NSURLIsDirectoryKey] boolValue] ||
      [rootInfo[NSURLIsSymbolicLinkKey] boolValue] ||
      [rootInfo[NSURLIsPackageKey] boolValue]) return nil;
  __block BOOL failed = NO;
  NSDirectoryEnumerator<NSURL *> *walker = [NSFileManager.defaultManager enumeratorAtURL:root
    includingPropertiesForKeys:keys options:NSDirectoryEnumerationSkipsHiddenFiles | NSDirectoryEnumerationSkipsPackageDescendants
    errorHandler:^BOOL(NSURL *, NSError *) { failed = YES; return NO; }];
  if (!walker) return nil;
  NSUInteger rootParts = root.pathComponents.count;
  NSUInteger examined = 0;
  NSMutableArray *found = [NSMutableArray array];
  for (NSURL *url in walker) {
    @autoreleasepool {
      if (++examined > 100000) { *overflow = YES; return nil; }
      NSArray<NSString *> *parts = url.pathComponents;
      if (parts.count <= rootParts ||
          ![[parts subarrayWithRange:NSMakeRange(0, rootParts)] isEqualToArray:root.pathComponents] ||
          !MusicBeeFolderSegment(url.lastPathComponent)) { [walker skipDescendants]; continue; }
      NSDictionary *values = [url resourceValuesForKeys:keys error:NULL];
      if (!values || [values[NSURLIsSymbolicLinkKey] boolValue] || [values[NSURLIsPackageKey] boolValue]) {
        [walker skipDescendants];
        continue;
      }
      if (![values[NSURLIsRegularFileKey] boolValue] || !url.pathExtension.length) continue;
      UTType *kind = [UTType typeWithFilenameExtension:url.pathExtension];
      if (![kind conformsToType:UTTypeAudio] && [url.pathExtension caseInsensitiveCompare:@"flac"] != NSOrderedSame) continue;
      NSArray *relative = [parts subarrayWithRange:NSMakeRange(rootParts, parts.count - rootParts)];
      NSArray *parents = [relative subarrayWithRange:NSMakeRange(0, relative.count - 1)];
      NSArray *folderParts = [@[root.lastPathComponent] arrayByAddingObjectsFromArray:parents];
      if (found.count >= 2000) { *overflow = YES; return nil; }
      [found addObject:@{ @"url": url, @"relative": relative, @"folder": [folderParts componentsJoinedByString:@"/"],
        @"order": [relative componentsJoinedByString:@"/"] }];
    }
  }
  if (failed) return nil;
  return [found sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *left, NSDictionary *right) {
    return [left[@"order"] compare:right[@"order"] options:NSLiteralSearch];
  }];
}
