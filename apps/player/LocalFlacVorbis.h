// The small read-only subset of RFC 9639 (FLAC) and Vorbis comments needed by the player.
#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>
#include <utility>
#include <vector>

namespace pocket_hifi {
using VorbisTags = std::vector<std::pair<std::string, std::string>>;

inline VorbisTags parseVorbisComments(const std::vector<uint8_t> &packet) {
  std::size_t cursor = 0;
  auto nextLength = [&](uint32_t &value) {
    if (packet.size() - cursor < 4) return false;
    const uint8_t *p = packet.data() + cursor;
    value = uint32_t(p[0]) | uint32_t(p[1]) << 8 | uint32_t(p[2]) << 16 | uint32_t(p[3]) << 24;
    cursor += 4;
    return true;
  };
  uint32_t vendor, entries;
  if (!nextLength(vendor) || vendor > packet.size() - cursor) return {};
  cursor += vendor;
  if (!nextLength(entries) || entries > 1024) return {};
  VorbisTags result;
  for (uint32_t i = 0; i < entries; ++i) {
    uint32_t length;
    if (!nextLength(length) || length > packet.size() - cursor) return {};
    const auto start = reinterpret_cast<const char *>(packet.data() + cursor);
    cursor += length;
    if (length == 0 || length > 4096) continue;
    std::string text(start, length);
    auto separator = text.find('=');
    if (separator == text.npos || separator == 0 || separator > 32) continue;
    std::string key = text.substr(0, separator);
    bool usable = true;
    for (char &ch : key) {
      if (ch < ' ' || ch > '~') { usable = false; break; }
      if (ch >= 'a' && ch <= 'z') ch -= 'a' - 'A';
    }
    if (usable) result.emplace_back(std::move(key), text.substr(separator + 1));
  }
  return cursor == packet.size() ? result : VorbisTags{};
}

// Skip non-comment blocks without reading their payloads, including artwork and padding.
template <typename ReadAt> VorbisTags readFlacVorbisComments(ReadAt read) {
  uint8_t header[4];
  if (!read(0, header, 4) || std::memcmp(header, "fLaC", 4) != 0) return {};
  std::size_t offset = 4;
  constexpr std::size_t scanLimit = 64 * 1024 * 1024;
  for (std::size_t block = 0; block < 64; ++block) {
    if (offset > scanLimit || !read(offset, header, 4)) return {};
    offset += 4;
    const unsigned kind = header[0] & 0x7f;
    const bool last = (header[0] & 0x80) != 0;
    const std::size_t length = std::size_t(header[1]) << 16 | std::size_t(header[2]) << 8 | header[3];
    if ((block == 0 && (kind != 0 || length != 34)) || kind == 127) return {};
    if (kind == 4) {
      if (length < 8 || length > 256 * 1024) return {};
      std::vector<uint8_t> packet(length);
      return read(offset, packet.data(), length) ? parseVorbisComments(packet) : VorbisTags{};
    }
    if (last) break;
    offset += length;
  }
  return {};
}
}  // namespace pocket_hifi
