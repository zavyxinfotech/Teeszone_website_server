import { FastifyInstance, FastifyPluginOptions } from "fastify";
import routes from "./videos.route";

export default async function videosPlugin(
  fastify: FastifyInstance,
  _opts: FastifyPluginOptions
) {
  for (const r of routes) {
    fastify.route(r);
  }
}
