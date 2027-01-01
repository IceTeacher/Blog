import { describe, expect, it } from "vitest";
import {
  extractMediaUrls,
  parseMp4Dimensions,
  parseSvgDimensions,
  parseWebmDimensions,
} from "../../scripts/sync-media-dimensions.ts";

/**
 * 构造最小合法 MP4 `moov -> trak -> tkhd` 二进制样本（支持 version 0/1 与旋转矩阵）
 */
function buildMinimalMp4Buffer(
  width: number,
  height: number,
  options: { version?: 0 | 1; rotated?: boolean } = {},
): Buffer {
  const version = options.version ?? 0;
  const tkhdPayloadSize = version === 1 ? 96 : 84;
  const tkhd = Buffer.alloc(8 + tkhdPayloadSize);
  tkhd.writeUInt32BE(tkhd.length, 0);
  tkhd.write("tkhd", 4, "ascii");
  tkhd.writeUInt8(version, 8);

  const matrixOffset = 8 + (version === 1 ? 52 : 40);
  if (options.rotated) {
    // 90 度旋转矩阵：[0, 1, 0, -1, 0, 0, ...] (16.16 定点)
    tkhd.writeInt32BE(0, matrixOffset);
    tkhd.writeInt32BE(0x00010000, matrixOffset + 4);
  } else {
    // 单位矩阵：[1, 0, 0, 0, 1, 0, ...]
    tkhd.writeInt32BE(0x00010000, matrixOffset);
    tkhd.writeInt32BE(0, matrixOffset + 4);
  }

  const widthOffset = 8 + (version === 1 ? 88 : 76);
  tkhd.writeUInt32BE(width * 65536, widthOffset);
  tkhd.writeUInt32BE(height * 65536, widthOffset + 4);

  const trakHeader = Buffer.alloc(8);
  trakHeader.writeUInt32BE(8 + tkhd.length, 0);
  trakHeader.write("trak", 4, "ascii");
  const trak = Buffer.concat([trakHeader, tkhd]);

  const moovHeader = Buffer.alloc(8);
  moovHeader.writeUInt32BE(8 + trak.length, 0);
  moovHeader.write("moov", 4, "ascii");
  return Buffer.concat([moovHeader, trak]);
}

describe("外链媒体尺寸同步解析器（图片 + MP4/WebM 视频）", () => {
  it("应提取 Frontmatter、Markdown 图、HTML 图片/视频及 ::video 指令中的外链 URL 并忽略代码块", () => {
    const md = [
      "---",
      'image: "https://cdn.example.com/cover.webp"',
      "---",
      "",
      "![插图](https://cdn.example.com/a.webp)",
      '<video src="https://cdn.example.com/demo.mp4 " poster="https://cdn.example.com/poster.webp"></video>',
      '::video{src="https://cdn.example.com/showcase.mp4" poster="https://cdn.example.com/p2.webp" preset="showcase"}',
      "```html",
      '<img src="https://cdn.example.com/ignored.png" />',
      "```",
    ].join("\n");

    const urls = extractMediaUrls(md).toSorted();
    expect(urls).toEqual([
      "https://cdn.example.com/a.webp",
      "https://cdn.example.com/cover.webp",
      "https://cdn.example.com/demo.mp4",
      "https://cdn.example.com/p2.webp",
      "https://cdn.example.com/poster.webp",
      "https://cdn.example.com/showcase.mp4",
    ]);
  });

  it("应正确解析 MP4 version 0/1、尾部偏移片段及 90 度旋转视频分辨率", () => {
    expect(parseMp4Dimensions(buildMinimalMp4Buffer(1920, 1080))).toEqual({ width: 1920, height: 1080 });
    expect(parseMp4Dimensions(buildMinimalMp4Buffer(1280, 720, { version: 1 }))).toEqual({ width: 1280, height: 720 });
    expect(parseMp4Dimensions(buildMinimalMp4Buffer(1920, 1080, { rotated: true }))).toEqual({
      width: 1080,
      height: 1920,
    });

    // 模拟从尾部 Range 截断读取（前有非 box 边界噪声字节）
    const tailChunk = Buffer.concat([Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x11]), buildMinimalMp4Buffer(1920, 1080)]);
    expect(parseMp4Dimensions(tailChunk)).toEqual({ width: 1920, height: 1080 });
  });

  it("应正确解析 WebM EBML 视频像素宽高与 SVG viewBox 宽高", () => {
    // 构造最小 Video(0xE0) -> PixelWidth(0xB0)=1920 (0x0780) + PixelHeight(0xBA)=1080 (0x0438)
    const videoPayload = Buffer.from([0xb0, 0x82, 0x07, 0x80, 0xba, 0x82, 0x04, 0x38]);
    const videoEl = Buffer.concat([Buffer.from([0xe0, 0x80 | videoPayload.length]), videoPayload]);
    expect(parseWebmDimensions(videoEl)).toEqual({ width: 1920, height: 1080 });

    expect(parseSvgDimensions('<svg viewBox="0 0 940 658"></svg>')).toEqual({ width: 940, height: 658 });
    expect(parseSvgDimensions('<svg width="744px" height="82px"></svg>')).toEqual({ width: 744, height: 82 });
  });
});
