// Every game mode, in the order they show in the lobby.
import { GRID_MODES } from './grid.js';

export const MODES = [...GRID_MODES];
export const MODE_IDS = MODES.map((m) => m.id);
export const getMode = (id) => MODES.find((m) => m.id === id) || MODES[0];
