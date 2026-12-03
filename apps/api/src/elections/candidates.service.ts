import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { UpdateCandidateDto } from './dto/update-candidate.dto';

export const CANDIDATE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/**
 * 允許的照片格式，一律以檔頭判斷，不信任瀏覽器送來的 Content-Type。
 * 照片放在 storage.ncuesa.org.tw 公開提供，若讓 HTML 或 SVG 混進去，
 * 就等於在學生會網域上開了一個可以執行腳本的頁面。
 */
const PHOTO_FORMATS = [
  { ext: 'jpg', mime: 'image/jpeg', matches: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    ext: 'png',
    mime: 'image/png',
    matches: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    ext: 'webp',
    mime: 'image/webp',
    matches: (b: Buffer) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
];

@Injectable()
export class CandidatesService {
  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
  ) {}

  private async assertElectionNotStarted(electionId: string) {
    const election = await this.prisma.election.findUnique({
      where: { id: electionId },
    });
    if (!election) throw new NotFoundException('Election not found');

    const now = new Date();
    if (election.startTime && now >= new Date(election.startTime)) {
      throw new BadRequestException('Election has already started. Candidates cannot be modified.');
    }
  }

  async create(electionId: string, dto: CreateCandidateDto) {
    await this.assertElectionNotStarted(electionId);
    return this.prisma.candidate.create({
      data: {
        ...dto,
        electionId,
      },
    });
  }

  /** 上傳候選人照片到 R2，回傳公開網址；網址再由管理員存進候選人資料 */
  async uploadPhoto(electionId: string, file?: Express.Multer.File) {
    await this.assertElectionNotStarted(electionId);

    if (!file?.buffer?.length) {
      throw new BadRequestException('PHOTO_FILE_REQUIRED');
    }
    if (file.size > CANDIDATE_PHOTO_MAX_BYTES) {
      throw new BadRequestException('PHOTO_TOO_LARGE');
    }
    const format = PHOTO_FORMATS.find((f) => file.buffer.length >= 12 && f.matches(file.buffer));
    if (!format) {
      throw new BadRequestException('PHOTO_FORMAT_UNSUPPORTED');
    }

    const url = await this.storage.putPublicObject(
      `candidates/${electionId}/${randomUUID()}.${format.ext}`,
      file.buffer,
      format.mime,
    );
    return { url };
  }

  async findAll(electionId: string) {
    return this.prisma.candidate.findMany({
      where: { electionId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findOne(id: string) {
    const candidate = await this.prisma.candidate.findUnique({
      where: { id },
    });
    if (!candidate) {
      throw new NotFoundException('Candidate not found');
    }
    return candidate;
  }

  async update(id: string, dto: UpdateCandidateDto) {
    const candidate = await this.findOne(id);
    await this.assertElectionNotStarted(candidate.electionId);
    return this.prisma.candidate.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string) {
    const candidate = await this.findOne(id);
    await this.assertElectionNotStarted(candidate.electionId);
    await this.prisma.candidate.delete({
      where: { id },
    });
    return { success: true };
  }
}
