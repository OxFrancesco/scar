import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://scar.buddytools.org",
  devToolbar: { enabled: false },
  // One page, so its styles and its small script go into the HTML and nothing blocks the first picture.
  build: { inlineStylesheets: "always" },
});
