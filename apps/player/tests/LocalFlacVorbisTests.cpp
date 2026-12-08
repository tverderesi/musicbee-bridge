#include "../LocalFlacVorbis.h"
#include <cassert>
#include <fstream>
#include <initializer_list>
#include <iostream>
#include <iterator>

using namespace pocket_hifi;

static void putLE(std::vector<uint8_t> &out, uint32_t value) {
  for (unsigned i = 0; i < 4; ++i) out.push_back(static_cast<uint8_t>(value >> (8 * i)));
}

static void putBlock(std::vector<uint8_t> &out, uint8_t type, const std::vector<uint8_t> &payload) {
  out.push_back(type);
  for (int i = 2; i >= 0; --i) out.push_back(static_cast<uint8_t>(payload.size() >> (8 * i)));
  out.insert(out.end(), payload.begin(), payload.end());
}

static std::vector<uint8_t> vorbisPacket(std::initializer_list<std::string> fields) {
  std::vector<uint8_t> out;
  putLE(out, 0);  // no vendor string
  putLE(out, static_cast<uint32_t>(fields.size()));
  for (const auto &field : fields) {
    putLE(out, static_cast<uint32_t>(field.size()));
    out.insert(out.end(), field.begin(), field.end());
  }
  return out;
}

static VorbisTags fileTags(const std::vector<uint8_t> &file) {
  return readFlacVorbisComments([&](std::size_t offset, uint8_t *out, std::size_t length) {
    if (offset > file.size() || length > file.size() - offset) return false;
    std::memcpy(out, file.data() + offset, length);
    return true;
  });
}

int main(int argc, char **argv) {
  std::vector<uint8_t> flac = {'f', 'L', 'a', 'C'};
  putBlock(flac, 0, std::vector<uint8_t>(34));
  putBlock(flac, 6, std::vector<uint8_t>(2048, 0xfe));  // irrelevant opaque block
  putBlock(flac, 0x84, vorbisPacket({"title=Fixture", "ARTIST=Música", "trackNumber=03/10", "DISCNUMBER=2", "ignored"}));
  const VorbisTags expected = {
    {"TITLE", "Fixture"}, {"ARTIST", "Música"}, {"TRACKNUMBER", "03/10"}, {"DISCNUMBER", "2"},
  };
  assert(fileTags(flac) == expected);
  flac.pop_back();
  assert(fileTags(flac).empty());
  flac[0] = 'x';
  assert(fileTags(flac).empty());
  auto badLength = vorbisPacket({"TITLE=Fixture"});
  badLength[11] = 0xff;
  assert(parseVorbisComments(badLength).empty());
  auto badCount = vorbisPacket({"TITLE=Fixture"});
  badCount[7] = 0xff;
  assert(parseVorbisComments(badCount).empty());
  assert(parseVorbisComments(vorbisPacket({std::string(4097, 'x')})).empty());
  if (argc == 2) {
    std::ifstream file(argv[1], std::ios::binary);
    const std::vector<uint8_t> raw((std::istreambuf_iterator<char>(file)), {});
    auto tags = fileTags(raw);
    bool found = false;
    for (const auto &tag : tags) if (tag == std::make_pair(std::string("TITLE"), std::string("Synthetic FLAC"))) found = true;
    assert(found);
  }
  std::cout << "FLAC comment fixtures passed\n";
}
