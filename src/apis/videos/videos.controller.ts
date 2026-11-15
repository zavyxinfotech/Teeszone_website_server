import { FastifyReply, FastifyRequest } from "fastify";
import crypto from "crypto";
import { fmt } from "../../config";
import client from "../../utils/prisma";
import logger from "../../utils/logger";
import fallbackVideos from "../../data/productionVideos.json";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sendError = (reply: FastifyReply, error: any) => {
  const formatted = fmt.formatError(error);
  const { status, ...body } = formatted;
  reply.status(status).send(body);
};

class VideosController {
  list = async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      try {
        const rows = await client.productionVideo.findMany({
          where: { isActive: true },
          orderBy: { displayOrder: "asc" },
        });

        if (rows && rows.length > 0) {
          const mapped = rows.map((r) => {
            let vUrl = r.videoUrl;
            let thumb = r.thumbnailUrl;
            if (vUrl && vUrl.includes("amazonaws.com")) {
              const filename = vUrl.split("/").pop();
              if (filename) vUrl = `/videos/${filename}`;
            }
            if (thumb && thumb.includes("amazonaws.com")) {
              const match = thumb.match(/([0-9]{2}-[^/]+\.(webp|png))/i);
              if (match) thumb = `/portfolio/${match[1]}`;
            }
            return {
              ...r,
              videoUrl: vUrl,
              localVideoUrl: vUrl,
              thumbnailUrl: thumb,
              s3Url: r.videoUrl,
            };
          });
          return reply.send(
            fmt.formatResponse({ items: mapped, total: mapped.length }, "Active production videos")
          );
        }
      } catch (dbErr) {
        logger.warn({ dbErr }, "Database unreachable or empty, falling back to default production videos");
      }

      const items = (fallbackVideos as any[]).map((v, i) => ({
        id: v.id || `video-${i + 1}`,
        videoTitle: v.videoTitle,
        videoDescription: v.videoDescription,
        category: v.category || null,
        videoUrl: v.videoUrl || null,
        localVideoUrl: v.localVideoUrl || null,
        thumbnailUrl: v.thumbnailUrl,
        displayOrder: v.displayOrder || i + 1,
        isActive: v.isActive !== false,
      }));

      return reply.send(
        fmt.formatResponse({ items, total: items.length }, "Default production videos")
      );
    } catch (err) {
      sendError(reply, err);
    }
  };

  adminList = async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      try {
        const rows = await client.productionVideo.findMany({
          orderBy: { displayOrder: "asc" },
        });

        if (rows && rows.length > 0) {
          const mapped = rows.map((r) => {
            let vUrl = r.videoUrl;
            let thumb = r.thumbnailUrl;
            if (vUrl && vUrl.includes("amazonaws.com")) {
              const filename = vUrl.split("/").pop();
              if (filename) vUrl = `/videos/${filename}`;
            }
            if (thumb && thumb.includes("amazonaws.com")) {
              const match = thumb.match(/([0-9]{2}-[^/]+\.(webp|png))/i);
              if (match) thumb = `/portfolio/${match[1]}`;
            }
            return {
              ...r,
              videoUrl: vUrl,
              localVideoUrl: vUrl,
              thumbnailUrl: thumb,
              s3Url: r.videoUrl,
            };
          });
          return reply.send(
            fmt.formatResponse({ items: mapped, total: mapped.length }, "All production videos")
          );
        }
      } catch (dbErr) {
        logger.warn({ dbErr }, "Database unreachable or empty for admin videos, using fallback");
      }

      const items = (fallbackVideos as any[]).map((v, i) => ({
        id: v.id || `video-${i + 1}`,
        videoTitle: v.videoTitle,
        videoDescription: v.videoDescription,
        category: v.category || null,
        videoUrl: v.videoUrl || null,
        localVideoUrl: v.localVideoUrl || null,
        thumbnailUrl: v.thumbnailUrl,
        displayOrder: v.displayOrder || i + 1,
        isActive: v.isActive !== false,
      }));

      return reply.send(
        fmt.formatResponse({ items, total: items.length }, "Admin production videos")
      );
    } catch (err) {
      sendError(reply, err);
    }
  };

  create = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = req.body as {
        videoTitle: string;
        videoDescription: string;
        category?: string;
        videoUrl?: string;
        thumbnailUrl: string;
        displayOrder?: number;
        isActive?: boolean;
      };

      const newItem = await client.productionVideo.create({
        data: {
          id: crypto.randomUUID(),
          videoTitle: body.videoTitle,
          videoDescription: body.videoDescription,
          category: body.category || null,
          videoUrl: body.videoUrl || null,
          thumbnailUrl: body.thumbnailUrl,
          displayOrder: body.displayOrder ?? 0,
          isActive: body.isActive ?? true,
        },
      });

      return reply.status(201).send(fmt.formatResponse(newItem, "Production video created"));
    } catch (err) {
      sendError(reply, err);
    }
  };

  update = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const params = req.params as { id: string };
      const body = req.body as Record<string, any>;

      const updated = await client.productionVideo.update({
        where: { id: params.id },
        data: body,
      });

      return reply.send(fmt.formatResponse(updated, "Production video updated"));
    } catch (err) {
      sendError(reply, err);
    }
  };

  delete = async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      const params = req.params as { id: string };
      await client.productionVideo.delete({
        where: { id: params.id },
      });

      return reply.send(fmt.formatResponse({ success: true, id: params.id }, "Production video deleted"));
    } catch (err) {
      sendError(reply, err);
    }
  };
}

export default new VideosController();
