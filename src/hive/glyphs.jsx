/* Hive's icons come from Phosphor (https://phosphoricons.com), never hand-drawn.
   GLYPHS are the app-tile glyphs (keys are stored in people's layouts, so keep them);
   UI are the icons on Hive's own buttons and menus. */
import {
  AddressBook, AirplaneTilt, Gavel, ArrowUpRight, Barn, Binoculars, BookOpen, CalendarBlank, CaretRight, ListChecks, Note, ChartBar, Check, Circle, Coffee, CookingPot, Cow,
  DiceFive, Flask, Folder, ForkKnife, Gear, Graph, Heart, House, Kanban, Leaf, Lightning, MagnifyingGlass, MinusCircle,
  MoonStars, MusicNotes, Palette, PencilSimple, Planet, Plus, PlusSquare, Pulse, SquaresFour, Layout, Star, Thermometer, Ticket,
  Briefcase, MapTrifold, Wallet, Waves, Wine, Wrench,
} from '@phosphor-icons/react';

const G = (Icon) => function Glyph(props) { return <Icon weight="bold" aria-hidden="true" {...props} />; };

export const GLYPHS = {
  board: G(Kanban),
  barn: G(Barn),
  cow: G(Cow),
  graph: G(Graph),
  pot: G(CookingPot),
  fork: G(ForkKnife),
  wave: G(Waves),
  thermo: G(Thermometer),
  wrench: G(Wrench),
  moon: G(MoonStars),
  plane: G(AirplaneTilt),
  gavel: G(Gavel),
  binoculars: G(Binoculars),
  leaf: G(Leaf),
  book: G(BookOpen),
  cup: G(Coffee),
  glass: G(Wine),
  dice: G(DiceFive),
  pulse: G(Pulse),
  ticket: G(Ticket),
  orbit: G(Planet),
  chart: G(ChartBar),
  wallet: G(Wallet),
  briefcase: G(Briefcase),
  calendar: G(CalendarBlank),
  tasklist: G(ListChecks),
  note: G(Note),
  people: G(AddressBook),
  map: G(MapTrifold),
  flask: G(Flask),
  gear: G(Gear),
  star: G(Star),
  heart: G(Heart),
  home: G(House),
  bolt: G(Lightning),
  music: G(MusicNotes),
};

export const UI = {
  search: G(MagnifyingGlass),
  edit: G(PencilSimple),
  minus: G(MinusCircle),
  plus: G(Plus),
  grid: G(SquaresFour),
  palette: G(Palette),
  arrow: G(ArrowUpRight),
  chevron: () => <CaretRight weight="bold" className="widget-go" aria-hidden="true" />,
  check: G(Check),
  folder: G(Folder),
  size: G(Layout),
  library: G(PlusSquare),
};

export const Fallback = G(Circle);
