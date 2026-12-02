import { createSignal, onSettled, Show } from "solid-js";
import { Application } from "pixi.js";

type StageProps = {
  // Called once the renderer is up and its canvas attached. The cleanup it
  // returns runs when the stage is disposed, before the app is destroyed.
  onReady: (app: Application) => (() => void) | void;
};

// The PixiJS canvas a watch is drawn on. Stage owns the Application: it starts
// it, hands it to `onReady`, and destroys it exactly once.
export function Stage(props: StageProps) {
  let host: HTMLDivElement | undefined;
  const [failure, setFailure] = createSignal<string | undefined>(undefined);

  onSettled(() => {
    if (host === undefined) {
      return;
    }

    const container = host;
    const app = new Application();
    let isDisposed = false;
    let isDestroyed = false;
    let isReady = false;
    let cleanup: (() => void) | void = undefined;

    function destroyApp() {
      if (isDestroyed) {
        return;
      }

      isDestroyed = true;
      app.destroy(true);
    }

    function showFailure(error: unknown) {
      console.error("The PixiJS renderer failed to start", error);

      if (!isDisposed) {
        setFailure(String(error));
      }
    }

    // init is async; if the stage is disposed first, destroy once init settles.
    void app.init({ resizeTo: container, background: "#07090c", antialias: true }).then(() => {
      if (isDisposed) {
        destroyApp();

        return;
      }

      container.appendChild(app.canvas);

      try {
        cleanup = props.onReady(app);
      } catch (error) {
        destroyApp();
        showFailure(error);

        return;
      }

      // onReady may dispose the stage's owner itself; finish that disposal now.
      if (isDisposed) {
        try {
          cleanup?.();
        } finally {
          destroyApp();
        }

        return;
      }

      isReady = true;
    }, showFailure);

    return () => {
      isDisposed = true;

      if (!isReady) {
        return;
      }

      try {
        cleanup?.();
      } finally {
        destroyApp();
      }
    };
  });

  return (
    <div
      class="stage"
      ref={(element) => {
        host = element;
      }}
    >
      <Show when={failure() !== undefined}>
        <p class="stage-failure" role="alert">
          The renderer couldn't start: {failure()}
        </p>
      </Show>
    </div>
  );
}
