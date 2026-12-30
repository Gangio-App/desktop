// vite `?asset` imports resolve to a data URL string
declare module "*?asset" {
  const src: string;
  export default src;
}

// vite `?raw` imports resolve to the file contents as a string
declare module "*?raw" {
  const content: string;
  export default content;
}

declare module "*?inline" {
  const dataUrl: string;
  export default dataUrl;
}
