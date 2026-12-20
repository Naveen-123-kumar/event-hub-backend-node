import { once } from "node:events";
import { PassThrough } from "node:stream";
import { Upload } from "@aws-sdk/lib-storage";
import PDFDocument from "pdfkit";
import { reportStorageClient, type ReportStorageConfig } from "./report-storage";

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export class ReportOutput {
  private readonly client;
  private readonly stream = new PassThrough({ highWaterMark: 64 * 1024 });
  private readonly upload;
  private readonly uploading;
  private readonly pdf?: PDFKit.PDFDocument;

  constructor(storage: ReportStorageConfig, key: string, format: "csv" | "pdf", title: string) {
    this.client = reportStorageClient(storage);
    this.upload = new Upload({
      client: this.client,
      params: {
        Bucket: storage.bucket, Key: key, Body: this.stream,
        ContentType: format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8",
        ServerSideEncryption: "AES256",
      },
      queueSize: 2,
      leavePartsOnError: false,
    });
    if (format === "pdf") {
      this.pdf = new PDFDocument({ margin: 36, size: "A4" });
      this.pdf.on("error", (error) => this.stream.destroy(error));
      this.pdf.pipe(this.stream);
      this.pdf.fontSize(16).text(title);
      this.pdf.moveDown();
    }
    this.stream.on("error", (error) => this.pdf?.destroy(error));
    this.uploading = this.upload.done();
    void this.uploading.catch((error: unknown) =>
      this.stream.destroy(error instanceof Error ? error : new Error(String(error))),
    );
  }

  async row(values: string[]) {
    if (this.stream.destroyed) throw this.stream.errored ?? new Error("Report upload stream closed");
    if (this.pdf) {
      this.pdf.fontSize(9).text(values.join(" | "));
      if (this.pdf.isPaused()) await once(this.pdf, "resume");
    } else {
      const line = `${values.map(csvCell).join(",")}\r\n`;
      if (!this.stream.write(line)) await once(this.stream, "drain");
    }
  }

  async finish() {
    if (this.pdf) this.pdf.end();
    else this.stream.end();
    await this.uploading;
  }

  async abort(error: unknown) {
    this.stream.destroy(error instanceof Error ? error : new Error(String(error)));
    this.pdf?.destroy();
    await this.upload.abort();
    await this.uploading.catch(() => undefined);
  }

  close() {
    this.client.destroy();
  }
}
