const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../plugin/lib/autostart.js');

test('czas działania Resolve z programu ps', () => {
  assert.equal(A.parseEtime('02:05'), 125);
  assert.equal(A.parseEtime('1-01:00:01'), 90001);
  assert.equal(A.parseEtime('x'), null);
  assert.equal(A.ageFromPs(' 00:30 /Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/MacOS/Resolve\n 09:00 /usr/bin/ResolveHelper\n'), 30);
  assert.equal(A.ageFromPs('09:00 /bin/zsh'), null);
});

test('samo otwarcie przez Resolve jest rozpoznane, ręczne nie', () => {
  const now = 1e12;
  const old = now - 1e8;
  // Okno było otwarte przy zamknięciu Resolve: pierwsze uruchomienie w nowej sesji.
  assert.equal(A.isAutomatic({ start: old, open: true }, 300, now), true);
  // Drugie uruchomienie w tej samej sesji to już użytkownik.
  assert.equal(A.isAutomatic({ start: now - 300000, open: false }, 300, now), false);
  assert.equal(A.isAutomatic({ start: now - 10000, open: false }, 10, now), false);
  // Okno zamknięte wcześniej ręcznie: późne uruchomienie z menu działa od razu.
  assert.equal(A.isAutomatic({ start: old, open: false }, 60, now), false);
  assert.equal(A.isAutomatic(null, 60, now), false);
  // Kilka sekund po starcie Resolve nikt nie zdążył kliknąć w menu.
  assert.equal(A.isAutomatic(null, 8, now), true);
  // Nie wiadomo, od kiedy działa Resolve: okno się pokazuje.
  assert.equal(A.isAutomatic({ start: old, open: true }, null, now), false);
});
