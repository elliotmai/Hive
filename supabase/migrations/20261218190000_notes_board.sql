-- Notes pinboard (src/hive/Notes.jsx): where a note sits on its owner's board,
-- and its paper color. Null position means "not placed yet": the board puts it
-- in the first free spot. Null color means the color picked from its id.
alter table notes.items
  add column if not exists board_x real check (board_x is null or board_x between 0 and 20000),
  add column if not exists board_y real check (board_y is null or board_y between 0 and 20000),
  add column if not exists color text check (color is null or color in ('yellow', 'mint', 'coral', 'sky', 'lilac'));
