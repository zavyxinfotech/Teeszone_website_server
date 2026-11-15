import { FastifyInstance, FastifyPluginOptions } from "fastify";
import routes from "./portfolio.route";

export default async function portfolioPlugin(
  fastify: FastifyInstance,
  _opts: FastifyPluginOptions
) {
  for (const r of routes) {
    fastify.route(r);
  }
}
