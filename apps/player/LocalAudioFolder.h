// Shared native folder importer. All paths stay in the native bridge; the UI receives display names.
#import <Foundation/Foundation.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <sys/stat.h>

static BOOL MusicBeeFolderSegment(NSString *segment) {
  if (![segment isKindOfClass:NSString.class] ||
      ![segment stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length ||
      [segment isEqualToString:@"."] || [segment isEqualToString:@".."]) return NO;
  if ([segment containsString:@"/"] || [segment containsString:@"\\"]) return NO;
  return [segment rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound;
}

// Using lstat on the selected path checks its final component, not any system alias
// above it (e.g., Darwin's /var). Do not call realpath on children or on a symlink root.
static BOOL MusicBeeNativeFileKind(NSURL *url, BOOL directory) {
  if (!url.isFileURL) return NO;
  NSString *path = url.path;
  while (path.length > 1 && [path hasSuffix:@"/"]) path = [path substringToIndex:path.length - 1];
  const char *name = path.fileSystemRepresentation;
  struct stat info = {};
  if (!name || lstat(name, &info) != 0) return NO;
  return directory ? S_ISDIR(info.st_mode) : S_ISREG(info.st_mode);
}

// Recheck the chosen root and all relative path components at point of use.
static NSURL *MusicBeeURLUnderFolder(NSURL *root, NSArray *segments) {
  if (![segments isKindOfClass:NSArray.class] || !segments.count ||
      !MusicBeeNativeFileKind(root, YES)) return nil;
  NSURL *point = root;
  for (NSUInteger index = 0; index < segments.count; index++) {
    NSString *part = segments[index];
    if (!MusicBeeFolderSegment(part)) return nil;
    BOOL leaf = index + 1 == segments.count;
    point = [point URLByAppendingPathComponent:part isDirectory:!leaf];
    if (!MusicBeeNativeFileKind(point, !leaf)) return nil;
  }
  return point;
}

// Return no rows if the selected provider fails or exceeds the configured scan bound.
static NSArray<NSDictionary *> *MusicBeeScanFolder(NSURL *root, BOOL *overflow) {
  if (overflow) *overflow = NO;
  if (!MusicBeeNativeFileKind(root, YES) || !MusicBeeFolderSegment(root.lastPathComponent)) return nil;
  id package = nil;
  if (![root getResourceValue:&package forKey:NSURLIsPackageKey error:NULL] || [package boolValue]) return nil;

  NSMutableArray<NSDictionary *> *pending = [NSMutableArray arrayWithObject:@{@"url": root, @"parts": @[]}];
  NSMutableArray<NSDictionary *> *found = [NSMutableArray array];
  NSUInteger examined = 0;
  while (pending.count) {
    @autoreleasepool {
      NSDictionary *next = pending.lastObject;
      [pending removeLastObject];
      NSURL *directory = next[@"url"];
      NSArray<NSString *> *parent = next[@"parts"];
      if (!MusicBeeNativeFileKind(directory, YES)) return nil;
      // Only shallow listings: entries never direct us to a path outside the directory
      // being listed. Foundation may serialize that directory through /private/var
      // while the original picker uses /var. Use just each listed filename.
      NSArray<NSURL *> *children = [NSFileManager.defaultManager contentsOfDirectoryAtURL:directory
        includingPropertiesForKeys:nil options:NSDirectoryEnumerationSkipsHiddenFiles error:NULL];
      if (!children) return nil;
      if (children.count > 100000 - examined) { if (overflow) *overflow = YES; return nil; }
      examined += children.count;
      for (NSURL *entry in children) {
        NSString *part = entry.lastPathComponent;
        if (!MusicBeeFolderSegment(part)) continue;
        NSURL *url = [directory URLByAppendingPathComponent:part];
        if (MusicBeeNativeFileKind(url, YES)) {
          id isPackage = nil;
          if ([url getResourceValue:&isPackage forKey:NSURLIsPackageKey error:NULL] && ![isPackage boolValue]) {
            [pending addObject:@{@"url": url, @"parts": [parent arrayByAddingObject:part]}];
          }
        } else if (MusicBeeNativeFileKind(url, NO)) {
          NSString *extension = url.pathExtension.lowercaseString;
          if (!extension.length) continue;
          UTType *kind = [UTType typeWithFilenameExtension:extension];
          if (![kind conformsToType:UTTypeAudio] && ![extension isEqualToString:@"flac"]) continue;
          if (found.count >= 2000) { if (overflow) *overflow = YES; return nil; }
          NSArray *relative = [parent arrayByAddingObject:part];
          NSArray *folderParts = [@[root.lastPathComponent] arrayByAddingObjectsFromArray:parent];
          [found addObject:@{@"url": url, @"relative": relative, @"folder": [folderParts componentsJoinedByString:@"/"],
            @"order": [relative componentsJoinedByString:@"/"]}];
        }
      }
    }
  }
  return [found sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *left, NSDictionary *right) {
    return [left[@"order"] compare:right[@"order"] options:NSLiteralSearch];
  }];
}
