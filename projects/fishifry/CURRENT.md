# Current

- cycle: 4
- waiting on the owner: B-0002 (say-so and amount for Sprite usage; connector in the dashboard; B-0001 clears after it), B-0004 (GitHub billing lock; P2 and the hosted P1 build clear after it).
- last gate that stopped progress on a primary door: B-0004 (P1, P2)
- in flight: one tandem per way W1-W7 (doors P3-P6); each writes app/src/ways/Wn/, app/test/Wn.*.test.ts and facts/tandem/Wn/.
- next: integrate the tandems (registry, typecheck, build, all tests), store keys and boundaries per way; then try the local Android build on the host for P1.
- how GitHub is reached from this host: gh.exe takes over a minute to start under load; a driver that holds the token in memory is kept outside the home.
