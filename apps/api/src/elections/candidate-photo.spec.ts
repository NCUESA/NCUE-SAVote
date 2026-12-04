import { BadRequestException } from '@nestjs/common';
import { CandidatesService } from './candidates.service';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const file = (buffer: Buffer, mimetype = 'image/png') =>
  ({ buffer, size: buffer.length, mimetype }) as Express.Multer.File;

function setup(startTime: Date | null = new Date(Date.now() + 86_400_000)) {
  const prisma = { election: { findUnique: jest.fn().mockResolvedValue({ id: 'e1', startTime }) } };
  const storage = {
    putPublicObject: jest.fn(async (key: string) => `https://storage.ncuesa.org.tw/savote/${key}`),
  };
  return { service: new CandidatesService(prisma as any, storage as any), storage };
}

describe('候選人照片上傳', () => {
  it('以檔頭判斷格式，不信任瀏覽器送來的 Content-Type', async () => {
    const { service, storage } = setup();
    const { url } = await service.uploadPhoto('e1', file(JPEG, 'image/png'));
    expect(storage.putPublicObject).toHaveBeenCalledWith(
      expect.stringMatching(/^candidates\/e1\/[0-9a-f-]{36}\.jpg$/),
      expect.any(Buffer),
      'image/jpeg',
    );
    expect(url).toMatch(/^https:\/\/storage\.ncuesa\.org\.tw\/savote\/candidates\/e1\//);
  });

  it('偽裝成圖片的 SVG 一律拒絕', async () => {
    const { service, storage } = setup();
    await expect(service.uploadPhoto('e1', file(SVG, 'image/png'))).rejects.toThrow('PHOTO_FORMAT_UNSUPPORTED');
    expect(storage.putPublicObject).not.toHaveBeenCalled();
  });

  it('選舉開始後不得再上傳', async () => {
    const { service } = setup(new Date(Date.now() - 1000));
    await expect(service.uploadPhoto('e1', file(PNG))).rejects.toThrow(BadRequestException);
  });

  it('沒有檔案時回報錯誤', async () => {
    const { service } = setup();
    await expect(service.uploadPhoto('e1', undefined)).rejects.toThrow('PHOTO_FILE_REQUIRED');
  });
});
