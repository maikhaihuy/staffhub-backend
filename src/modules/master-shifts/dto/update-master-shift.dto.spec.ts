import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateMasterShiftDto } from './update-master-shift.dto';
import { UpdateSubShiftDto } from '@modules/sub-shifts/dto/update-sub-shift.dto';

/**
 * `publishedAt` / `isClosed` change only through publish and the closed
 * endpoints (weekly-schedule-lifecycle), so the generic update DTOs must
 * reject them under the app's forbidNonWhitelisted validation.
 */
describe('generic shift update DTOs reject lifecycle flags', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const validate = (metatype: new () => object, value: object) =>
    pipe.transform(value, { type: 'body', metatype });

  it.each([
    [UpdateMasterShiftDto, { publishedAt: '2026-12-06T10:00:00Z' }],
    [UpdateMasterShiftDto, { isClosed: true }],
    [UpdateSubShiftDto, { isClosed: true }],
  ])('%p rejects %p', async (metatype, body) => {
    await expect(validate(metatype, body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('still accepts an ordinary update', async () => {
    await expect(
      validate(UpdateMasterShiftDto, { note: 'Tết' }),
    ).resolves.toMatchObject({ note: 'Tết' });
  });
});
