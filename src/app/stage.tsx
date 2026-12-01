import { createSignal, onSettled, Show } from "solid-js";
import { Application } from "pixi.js";

// The PixiJS canvas the ship is drawn on. Empty until the watch view renders into it.
export function Stage() {
  let host: HTMLDivElement | undefined;
  const [failure, setFailure] = createSignal<string | undefined>(undefined);

  onSettled(() => {
    if (host === undefined) {
      return;
    }

    const container = host;
    const app = new Application();
    let isDisposed = false;
    let isReady = false;

    // init is async; if the stage is disposed first, destroy once init settles.
    void app.init({ resizeTo: container, background: "#07090c", antialias: true }).then(
      () => {
        if (isDisposed) {
          app.destroy(true);

          return;
        }

        container.appendChild(app.canvas);
        isReady = true;
      },
      (error: unknown) => {
        console.error("The PixiJS renderer failed to start", error);
        setFailure(String(error));
      },
    );

    return () => {
      isDisposed = true;

      if (isReady) {
        app.destroy(true);
      }
    };
  });

  return (
    <>
      <div
        class="stage"
        ref={(element) => {
          host = element;
        }}
      />
      <Show when={failure() !== undefined}>
        <p class="stage-failure" role="alert">
          The renderer couldn't start: {failure()}
        </p>
      </Show>
    </>
  );
}
