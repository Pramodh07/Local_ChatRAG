import { describe, expect, it } from "vitest";
import {
  chunkPages,
  extractDocumentPagesFromBytes,
  isSupportedUpload,
  MAX_UPLOAD_BYTES,
  normalizeUploadMimeType,
  uploadExtension,
  validateUpload,
} from "@/modules/rag/document-processing";

describe("document-processing", () => {
  describe("uploadExtension", () => {
    it("extracts lowercased extensions only when a dot is present", () => {
      expect(uploadExtension("Notes.PDF")).toBe("pdf");
      expect(uploadExtension("archive.tar.md")).toBe("md");
      expect(uploadExtension("notes.")).toBe("");
      expect(uploadExtension("txt")).toBe("");
      expect(uploadExtension("md")).toBe("");
      expect(uploadExtension("markdown")).toBe("");
      expect(uploadExtension("pdf")).toBe("");
    });
  });

  describe("upload validation", () => {
    it("rejects dotless filenames whose whole name matches an extension", () => {
      expect(isSupportedUpload("txt", "application/octet-stream")).toBe(false);
      expect(isSupportedUpload("md", "application/octet-stream")).toBe(false);
      expect(isSupportedUpload("pdf", "application/octet-stream")).toBe(false);
      expect(normalizeUploadMimeType("pdf", "application/octet-stream")).toBe("text/plain");
    });

    it("enforces exact size and type boundaries", () => {
      expect(() => validateUpload("notes.txt", "text/plain", 0)).toThrow(/empty/);
      expect(() => validateUpload("notes.txt", "text/plain", -1)).toThrow(/empty/);
      expect(() => validateUpload("notes.txt", "text/plain", Number.NaN)).toThrow(/empty/);
      expect(() => validateUpload("notes.txt", "text/plain", 1.5)).toThrow(/empty/);
      expect(() => validateUpload("notes.txt", "text/plain", MAX_UPLOAD_BYTES)).not.toThrow();
      expect(() => validateUpload("notes.txt", "text/plain", MAX_UPLOAD_BYTES + 1)).toThrow(
        /4 MB or smaller/,
      );
      expect(() => validateUpload("notes.exe", "application/octet-stream", 10)).toThrow(
        /PDF, TXT, or Markdown/,
      );
    });
  });

  describe("extractDocumentPagesFromBytes", () => {
    it("rejects files claiming to be PDF without the %PDF- magic header", async () => {
      const fakePdf = new TextEncoder().encode("not really a pdf");
      await expect(
        extractDocumentPagesFromBytes({
          bytes: fakePdf,
          name: "spoofed.pdf",
          mimeType: "application/pdf",
        }),
      ).rejects.toThrow(/valid PDF/);
    });

    it("rejects whitespace-only text files", async () => {
      await expect(
        extractDocumentPagesFromBytes({
          bytes: new TextEncoder().encode("   \n\t\r\n "),
          name: "empty.txt",
          mimeType: "text/plain",
        }),
      ).rejects.toThrow(/no text/);
    });

    it("normalizes markdown MIME type for .md uploads", async () => {
      const result = await extractDocumentPagesFromBytes({
        bytes: new TextEncoder().encode("# Heading\nBody text"),
        name: "guide.md",
        mimeType: "application/octet-stream",
      });
      expect(result).toEqual({
        pages: ["# Heading\nBody text"],
        mimeType: "text/markdown",
      });
    });
  });

  describe("chunkPages", () => {
    it("strips null bytes, normalizes CRLF, and preserves 1-based page numbers when requested", () => {
      const chunks = chunkPages(["first\0\r\nline", "second\rpage"], true);
      expect(chunks).toEqual([
        { content: "first\nline", page: 1 },
        { content: "second\npage", page: 2 },
      ]);
      expect(chunkPages(["only"], false)).toEqual([{ content: "only", page: null }]);
    });

    it("enforces the 250,000 character extraction limit at the exact boundary", () => {
      const exact = "a".repeat(250_000);
      expect(chunkPages([exact]).length).toBeGreaterThan(0);
      expect(() => chunkPages([exact + "b"])).toThrow(/250,000 characters/);
    });

    it("terminates and advances even when chunkSize is smaller than overlap", () => {
      const text = "word ".repeat(60).trim();
      const chunks = chunkPages([text], false, 40);
      expect(chunks.length).toBeGreaterThan(1);
      expect(chunks[0]?.content.length).toBeLessThanOrEqual(40);
    });

    it("throws when all pages are blank", () => {
      expect(() => chunkPages(["   ", "\n\0"])).toThrow(/No text could be extracted/);
    });
  });
});
