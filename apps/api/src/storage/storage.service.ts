import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Cloudflare R2（S3 相容 API）。上傳的檔案經由 R2_PUBLIC_URL 公開，
 * 也就是綁在 bucket 上的自訂網域 storage.ncuesa.org.tw。
 *
 * 這個 bucket 與學生會其他服務共用，本系統的物件一律放在 R2_KEY_PREFIX 底下。
 * API 權杖只需要「Object Read & Write」並限定這一個 bucket，不要給帳號層級權限。
 *
 * 四個必要變數缺任何一個就停用上傳，系統其他功能照常運作，
 * 管理員仍可直接填寫照片網址。
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string;
  private readonly publicUrl: string;
  private readonly keyPrefix: string;

  constructor(config: ConfigService) {
    const accountId = config.get<string>('R2_ACCOUNT_ID');
    const accessKeyId = config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = config.get<string>('R2_SECRET_ACCESS_KEY');
    this.bucket = config.get<string>('R2_BUCKET') ?? '';
    this.publicUrl = (config.get<string>('R2_PUBLIC_URL') || 'https://storage.ncuesa.org.tw').replace(/\/+$/, '');
    this.keyPrefix = config.get<string>('R2_KEY_PREFIX') ?? 'savote/';

    if (accountId && accessKeyId && secretAccessKey && this.bucket) {
      this.client = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
        // SDK 3.729 起預設對每個請求附加 CRC 校驗標頭，Cloudflare 文件建議 R2 改回
        // 「需要時才算」，避免部分操作因不支援的校驗演算法被拒。
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
    } else {
      this.client = null;
      this.logger.warn('R2 未設定（R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET），照片上傳停用');
    }
  }

  get isConfigured(): boolean {
    return this.client !== null;
  }

  /** 上傳一個公開物件，回傳它的公開網址 */
  async putPublicObject(key: string, body: Buffer, contentType: string): Promise<string> {
    if (!this.client) {
      throw new ServiceUnavailableException('R2_NOT_CONFIGURED');
    }

    const fullKey = `${this.keyPrefix}${key}`;
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: fullKey,
          Body: body,
          ContentType: contentType,
          // 物件名稱是隨機 UUID，同一個網址的內容永遠不會變，可以長期快取
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } catch (err) {
      this.logger.error(`R2 上傳失敗（${fullKey}）：${err instanceof Error ? err.message : String(err)}`);
      throw new ServiceUnavailableException('R2_UPLOAD_FAILED');
    }

    return `${this.publicUrl}/${fullKey}`;
  }
}
