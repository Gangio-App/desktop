// vite `?asset` imports resolve to a data URL string
declare module "*?asset" {
  const src: string;
  export default src;
}
