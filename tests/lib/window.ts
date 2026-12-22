/** Some site code listens to the browser window as soon as it loads. These tests run without a browser. */
Object.assign(globalThis, { window: globalThis.window ?? Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval }) });
