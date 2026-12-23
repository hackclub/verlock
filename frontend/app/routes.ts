import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("admin", "routes/admin.tsx"),
  route("request-access", "routes/request-access.tsx"),
  route("approve/:id", "routes/approve.tsx"),
] satisfies RouteConfig;
