import * as migration_20270101_232637_initial from './20270101_232637_initial';

export const migrations = [
  {
    up: migration_20270101_232637_initial.up,
    down: migration_20270101_232637_initial.down,
    name: '20270101_232637_initial'
  },
];
