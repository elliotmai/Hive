/* Hive's icons come from Phosphor (https://phosphoricons.com), never hand-drawn.
   GLYPHS are the app-tile glyphs (keys are stored in people's layouts, so keep them);
   UI are the icons on Hive's own buttons and menus. */
import {
  AddressBook, AirplaneTilt, Gavel, ArrowUpRight, Barn, Binoculars, BookOpen, CalendarBlank, CaretRight, ListChecks, Note, ChartBar, Check, Circle, Coffee, CookingPot, Cow,
  DiceFive, Flask, Folder, ForkKnife, Gear, Graph, Heart, House, Kanban, Leaf, Lightning, MagnifyingGlass, MinusCircle,
  MoonStars, MusicNotes, Palette, PencilSimple, Planet, Plus, PlusSquare, Pulse, SquaresFour, Layout, Star, Thermometer, Ticket,
  Briefcase, CursorClick, MapTrifold, Wallet, Waves, Wine, Wrench,
  Bell, Camera, Car, ChatCircle, Compass, Drop, Envelope, Fire, Gift, GameController, Globe, Lightbulb, Package, PawPrint, Plant, ShoppingCart, Sun, Tree, Users, Bird,
} from '@phosphor-icons/react';
import { useWorld } from './shell/theme';

const G = (Icon) => function Glyph(props) { return <Icon weight="bold" aria-hidden="true" {...props} />; };

/** App symbols: bold lines on a painted tile; solid, cut out of the lamp's paper, in the painted worlds. */
const F = (Icon) => function Glyph(props) { return <Icon weight={useWorld() ? 'fill' : 'bold'} aria-hidden="true" {...props} />; };

export const GLYPHS = {
  board: F(Kanban),
  barn: F(Barn),
  cow: F(Cow),
  graph: F(Graph),
  pot: F(CookingPot),
  fork: F(ForkKnife),
  wave: F(Waves),
  thermo: F(Thermometer),
  wrench: F(Wrench),
  moon: F(MoonStars),
  plane: F(AirplaneTilt),
  gavel: F(Gavel),
  binoculars: F(Binoculars),
  leaf: F(Leaf),
  book: F(BookOpen),
  cup: F(Coffee),
  glass: F(Wine),
  dice: F(DiceFive),
  pulse: F(Pulse),
  ticket: F(Ticket),
  orbit: F(Planet),
  chart: F(ChartBar),
  wallet: F(Wallet),
  briefcase: F(Briefcase),
  calendar: F(CalendarBlank),
  tasklist: F(ListChecks),
  note: F(Note),
  people: F(AddressBook),
  map: F(MapTrifold),
  flask: F(Flask),
  cursor: F(CursorClick),
  gear: F(Gear),
  star: F(Star),
  heart: F(Heart),
  home: F(House),
  bolt: F(Lightning),
  music: F(MusicNotes),
  bell: F(Bell),
  camera: F(Camera),
  car: F(Car),
  chat: F(ChatCircle),
  compass: F(Compass),
  drop: F(Drop),
  mail: F(Envelope),
  fire: F(Fire),
  gift: F(Gift),
  game: F(GameController),
  globe: F(Globe),
  idea: F(Lightbulb),
  box: F(Package),
  paw: F(PawPrint),
  plant: F(Plant),
  cart: F(ShoppingCart),
  sun: F(Sun),
  tree: F(Tree),
  group: F(Users),
  bird: F(Bird),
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
