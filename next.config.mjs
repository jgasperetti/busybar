const behindCaddy = process.env.MEETING_BAR_TARGET === "caddy";

export default behindCaddy
  ? { basePath: "/meeting-bar", distDir: ".next-caddy", output: "standalone", trailingSlash: true }
  : {};
