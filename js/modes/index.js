// Every game mode, in the order they show in the lobby.
import { GRID_MODES } from './grid.js';
import { ULTIMATE } from './ultimate.js';
import { NOTAKTO } from './notakto.js';
import { CUBE } from './cube.js';
import { ORDER_CHAOS, NUMERICAL } from './twosided.js';
import { QUANTUM } from './quantum.js';

export const MODES = [...GRID_MODES.slice(0, 3), ULTIMATE, ...GRID_MODES.slice(3), NOTAKTO, CUBE, ORDER_CHAOS, NUMERICAL, QUANTUM];
export const MODE_IDS = MODES.map((m) => m.id);
export const getMode = (id) => MODES.find((m) => m.id === id) || MODES[0];
