# MusicBee Player app icon

The original artwork in [app-icon.svg](app-icon.svg) is a cyan note on a dark record. The same glyph is used across platforms, with an opaque iOS canvas, an inset macOS tile with transparent margins, and an Android adaptive icon with a themed monochrome layer. Android 7 uses the bundled legacy raster icons.

To regenerate the checked-in assets, run `python3 apps/player/scripts/generate-app-icons.py` from the repository root with Inkscape and Python's Pillow installed. Neither tool is needed for ordinary app builds.
