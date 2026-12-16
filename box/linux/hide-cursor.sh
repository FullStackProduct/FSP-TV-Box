#!/bin/sh
# Hides the desktop's mouse cursor, which otherwise sits on top of the TV screen.
# The box draws its own pointer when the phone is used as one.
#
# It makes a cursor theme in which every cursor is one see-through dot, and tells
# the desktop (labwc, as on Raspberry Pi OS) to use it. Run it once, then log out
# and in again or restart. To get the cursor back, remove the XCURSOR_THEME line
# from ~/.config/labwc/environment.

set -e
theme="$HOME/.local/share/icons/tvbox-none"
mkdir -p "$theme/cursors"
printf '[Icon Theme]\nName=tvbox-none\nComment=No cursor\n' > "$theme/index.theme"

# an Xcursor file holding one 1x1 picture with nothing in it
python3 - "$theme/cursors/left_ptr" <<'PY'
import struct, sys
image = struct.pack('<9I', 36, 0xfffd0002, 24, 1, 1, 1, 0, 0, 0) + struct.pack('<I', 0)
head = b'Xcur' + struct.pack('<3I', 16, 0x10000, 1) + struct.pack('<3I', 0xfffd0002, 24, 28)
open(sys.argv[1], 'wb').write(head + image)
PY

cd "$theme/cursors"
for name in default arrow pointer hand hand1 hand2 text xterm ibeam wait watch progress left_ptr_watch \
  crosshair cross move fleur grab grabbing all-scroll help question_arrow context-menu not-allowed no-drop \
  copy alias cell vertical-text zoom-in zoom-out col-resize row-resize n-resize s-resize e-resize w-resize \
  ne-resize nw-resize se-resize sw-resize ew-resize ns-resize nesw-resize nwse-resize top_left_arrow \
  sb_h_double_arrow sb_v_double_arrow top_side bottom_side left_side right_side top_left_corner \
  top_right_corner bottom_left_corner bottom_right_corner openhand closedhand dnd-move dnd-copy dnd-none; do
  [ -e "$name" ] || ln -s left_ptr "$name"
done

env="$HOME/.config/labwc/environment"
mkdir -p "$(dirname "$env")"
touch "$env"
grep -v '^XCURSOR_THEME=' "$env" > "$env.new" || true
echo 'XCURSOR_THEME=tvbox-none' >> "$env.new"
mv "$env.new" "$env"
echo "Cursor hidden from the next login."
