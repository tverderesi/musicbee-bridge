// Open only file descriptors already covered by the user's file/folder picker.
#pragma once
#import "LocalAudioFolder.h"
#include <cerrno>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <fcntl.h>
#include <unistd.h>

static const int MusicBeeReadFlags = O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK;

static int MusicBeeRegularFD(int fd) {
  if (fd < 0) return -1;
  struct stat info = {};
  if (fstat(fd, &info) == 0 && S_ISREG(info.st_mode)) return fd;
  close(fd);
  return -1;
}

// openat anchors each lookup to an already-open directory. Parent swaps and symlinks
// cannot redirect the walk between its component checks and the final file open.
static int MusicBeeOpenAuthorizedFolderFile(NSURL *root, NSArray<NSString *> *segments) {
  if (!root.isFileURL || !segments.count || !MusicBeeNativeFileKind(root, YES)) return -1;
  NSString *path = root.path;
  while (path.length > 1 && [path hasSuffix:@"/"]) path = [path substringToIndex:path.length - 1];
  int parent = open(path.fileSystemRepresentation, MusicBeeReadFlags | O_DIRECTORY);
  if (parent < 0) return -1;
  for (NSUInteger i = 0; i < segments.count; ++i) {
    NSString *part = segments[i];
    if (!MusicBeeFolderSegment(part)) { close(parent); return -1; }
    const bool leaf = i + 1 == segments.count;
    int next = openat(parent, part.fileSystemRepresentation, MusicBeeReadFlags | (leaf ? 0 : O_DIRECTORY));
    close(parent);
    if (next < 0) return -1;
    if (leaf) return MusicBeeRegularFD(next);
    parent = next;
  }
  close(parent);
  return -1;
}

static bool MusicBeeReadExactlyAt(int fd, std::size_t offset, uint8_t *bytes, std::size_t count) {
  while (count) {
    ssize_t n = pread(fd, bytes, count, static_cast<off_t>(offset));
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    const std::size_t used = static_cast<std::size_t>(n);
    offset += used;
    bytes += used;
    count -= used;
  }
  return true;
}

static const NSUInteger MusicBeeLyricsLimit = 256 * 1024;

static NSString *MusicBeeReadSidecarWithExtension(NSURL *root, NSArray<NSString *> *track, NSString *extension) {
  if (!track.count || !MusicBeeFolderSegment(track.lastObject)) return nil;
  NSString *basename = track.lastObject.stringByDeletingPathExtension;
  if (!MusicBeeFolderSegment(basename)) return nil;
  NSArray *parts = [[track subarrayWithRange:NSMakeRange(0, track.count - 1)]
    arrayByAddingObject:[basename stringByAppendingPathExtension:extension]];
  int fd = MusicBeeOpenAuthorizedFolderFile(root, parts);
  if (fd < 0) return nil;
  struct stat info = {};
  NSString *text = nil;
  if (fstat(fd, &info) == 0 && info.st_size > 0 && info.st_size <= MusicBeeLyricsLimit) {
    const std::size_t size = static_cast<std::size_t>(info.st_size);
    NSMutableData *data = [NSMutableData dataWithLength:size];
    uint8_t *bytes = static_cast<uint8_t *>(data.mutableBytes);
    if (MusicBeeReadExactlyAt(fd, 0, bytes, size) && !memchr(bytes, 0, size)) {
      uint8_t extra;
      ssize_t tail;
      do { tail = pread(fd, &extra, 1, static_cast<off_t>(size)); } while (tail < 0 && errno == EINTR);
      if (tail == 0) text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    }
  }
  close(fd);
  if ([text hasPrefix:@"\uFEFF"]) text = [text substringFromIndex:1];
  return text.length ? text : nil;
}

static NSString *MusicBeeReadLrc(NSURL *root, NSArray<NSString *> *track) {
  // No scanning or sibling matching: exactly the track's basename at the same approved path.
  return MusicBeeReadSidecarWithExtension(root, track, @"lrc") ?:
    MusicBeeReadSidecarWithExtension(root, track, @"LRC");
}
