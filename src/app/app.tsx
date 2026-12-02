import { createShip } from "../sim";
import { WatchView } from "../watch/watch-view";

// Until the game flow lands (skeleton slice 5), the app plays one watch.
// `?seed=<integer>` replays a watch's start; otherwise the seed is random.
export function App() {
  const seed = pickSeed();

  return (
    <main class="app">
      <WatchView
        ship={createShip(seed)}
        seed={seed}
        onEnd={(ship) => {
          console.info("The watch ended", ship);
        }}
        onFail={(failure) => {
          console.info("The watch failed", failure);
        }}
      />
    </main>
  );
}

function pickSeed(): number {
  const requested = Number.parseInt(new URLSearchParams(location.search).get("seed") ?? "", 10);

  if (Number.isInteger(requested)) {
    return requested;
  }

  return Math.floor(Math.random() * 2 ** 31);
}
