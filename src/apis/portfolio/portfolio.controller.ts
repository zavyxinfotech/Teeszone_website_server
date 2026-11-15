import { FastifyReply, FastifyRequest } from "fastify";
import crypto from "crypto";
import { fmt } from "../../config";
import client from "../../utils/prisma";
import logger from "../../utils/logger";
import fallbackClients from "../../data/portfolioClients.json";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class PortfolioController {
  list = async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      try {
        const rows = await client.clientPortfolio.findMany({
          where: { isActive: true },
          orderBy: { displayOrder: "asc" },
        });

        if (rows && rows.length > 0) {
          const mapped = rows.map((r) => {
            let img = r.imageUrl;
            if (img && img.includes("amazonaws.com")) {
              const match = img.match(/([0-9]{2}-[^/]+\.(webp|png))/i);
              if (match) img = `/portfolio/${match[1]}`;
            }
            return {
              ...r,
              imageUrl: img,
              s3Url: r.imageUrl,
            };
          });
          return reply.send(
            fmt.formatResponse({ items: mapped, total: mapped.length }, "Active portfolio items")
          );
        }
      } catch (dbErr) {
        logger.warn({ dbErr }, "Database unreachable or empty, falling back to default portfolio clients");
      }

      // Fallback data
      const items = (fallbackClients as any[]).map((c, i) => ({
        id: c.id || `portfolio-${i + 1}`,
        clientName: c.clientName,
        companyName: c.companyName || c.clientName,
        businessSector: c.businessSector,
        category: c.category || null,
        description: c.description,
        imageUrl: c.imageUrl || c.s3Url || c.webpUrl || c.localImageUrl,
        s3Url: c.s3Url || c.imageUrl,
        webpUrl: c.webpUrl,
        localImageUrl: c.localImageUrl,
        imageUrls: null,
        productDetails: c.productDetails || null,
        displayOrder: c.displayOrder || i + 1,
        isActive: c.isActive !== false,
      }));

      return reply.send(
        fmt.formatResponse({ items, total: items.length }, "Default portfolio items")
      );
    } catch (err) {
      sendError(reply, err);
    }
  };

  adminList = async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      try {
        const rows = await client.clientPortfolio.findMany({
          orderBy: { displayOrder: "asc" },
        });

        if (rows && rows.length > 0) {
          const mapped = rows.map((r) => {
            let img = r.imageUrl;
            if (img && img.includes("amazonaws.com")) {
              const match = img.match(/([0-9]{2}-[^/]+\.(webp|png))/i);
              if (match) img = `/portfolio/${match[1]}`;
            }
            return {
              ...r,
              imageUrl: img,
              s3Url: r.imageUrl,
            };
          });
          return reply.send(
            fmt.formatResponse({ items: mapped, total: mapped.length }, "All portfolio items")
          );
        }
      } catch (dbErr) {
        logger.warn({ dbErr }, "Database unreachable or empty for admin portfolio, using fallback");
      }

      const items = (fallbackClients as any[]).map((c, i) => ({
        id: c.id || `portfolio-${i + 1}`,
        clientName: c.clientName,
        companyName: c.companyName || c.clientName,
        businessSector: c.businessSector,
        category: c.category || null,
        description: c.description,
        imageUrl: c.imageUrl || c.s3Url || c.webpUrl || c.localImageUrl,
        s3Url: c.s3Url || c.imageUrl,
        webpUrl: c.webpUrl,
        localImageUrl: c.localImageUrl,
        imageUrls: null,
        productDetails: c.productDetails || null,
        displayOrder: c.displayOrder || i + 1,
        isActive: c.isActive !== false,
      }));

      return reply.send(
        fmt.formatResponse({ items, total: items.length }, "Admin portfolio items")
      );
    } catch (err) {
      sendError(reply, err);
    }
  };

  create = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = req.body as {
        clientName: string;
        companyName: string;
        businessSector: string;
        category?: string;
        description: string;
        imageUrl: string;
        imageUrls?: any;
        productDetails?: string;
        displayOrder?: number;
        isActive?: boolean;
      };

      const newItem = await client.clientPortfolio.create({
        data: {
          id: crypto.randomUUID(),
          clientName: body.clientName,
          companyName: body.companyName,
          businessSector: body.businessSector,
          category: body.category || null,
          description: body.description,
          imageUrl: body.imageUrl,
          imageUrls: body.imageUrls || null,
          productDetails: body.productDetails || null,
          displayOrder: body.displayOrder ?? 0,
          isActive: body.isActive ?? true,
        },
      });

      return reply.status(201).send(fmt.formatResponse(newItem, "Client portfolio item created"));
    } catch (err) {
      sendError(reply, err);
    }
  };

  update = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const params = req.params as { id: string };
      const body = req.body as Record<string, any>;

      const updated = await client.clientPortfolio.update({
        where: { id: params.id },
        data: body,
      });

      return reply.send(fmt.formatResponse(updated, "Client portfolio item updated"));
    } catch (err) {
      sendError(reply, err);
    }
  };

  delete = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const params = req.params as { id: string };
      await client.clientPortfolio.delete({
        where: { id: params.id },
      });

      return reply.send(fmt.formatResponse({ success: true, id: params.id }, "Client portfolio item deleted"));
    } catch (err) {
      sendError(reply, err);
    }
  };
}

export default new PortfolioController();
