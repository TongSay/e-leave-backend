import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";
export async function sanitizeImage(value: string) {
  try {
    if (!/^data:image\/(jpeg|png);base64,/.test(value) || value.length > 1500000) throw Error();
    const input = Buffer.from(value.split(",")[1], "base64");
    const image = sharp(input, {
      limitInputPixels: 12000000,
      failOn: "warning",
    });
    const { format } = await image.metadata();
    if (!["png", "jpeg"].includes(format)) throw Error();
    return await image
      .rotate()
      .resize({
        width: 1700,
        height: 1700,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#fff" })
      .jpeg({ quality: 84 })
      .toBuffer();
  } catch {
    throw new BadRequestException("Invalid image");
  }
}
