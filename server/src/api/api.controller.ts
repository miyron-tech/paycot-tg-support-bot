import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseIntPipe,
  Patch, Post, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ImportFailed, parseExport } from '../core/export.js';
import { Database } from '../database.js';
import { StatsService } from '../stats.service.js';
import { AddEmployeeDto, EditClientDto, EditEmployeeDto, PeriodQuery, toShift } from './dto.js';

const MAX_UPLOAD = 100 * 1024 * 1024;

@Controller()
export class ApiController {
  constructor(private readonly db: Database, private readonly stats: StatsService) {}

  @Get('overview')
  overview(@Query() { period }: PeriodQuery) {
    return this.stats.overview(period);
  }

  @Get('waiting')
  waiting() {
    return this.stats.waiting();
  }

  // --- сотрудники ---
  @Get('employees')
  employees(@Query() { period }: PeriodQuery) {
    return this.stats.employees(period);
  }

  /** Кого можно добавить: все, кого бот видел в чатах, кроме уже добавленных. */
  @Get('candidates')
  candidates() {
    const employees = this.db.employees();
    return [...this.db.users().values()]
      .filter((u) => !employees.has(u.id))
      .map(({ id, name, username }) => ({ id, name, username }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  @Post('employees')
  addEmployee(@Body() body: AddEmployeeDto) {
    if (this.db.employees().has(body.id)) throw new ConflictException('Этот сотрудник уже добавлен.');
    if (!this.db.users().has(body.id)) this.db.upsertUser(body.id, String(body.id));
    this.db.setEmployee(body.id, toShift(body.shift));
    return { id: body.id };
  }

  @Get('employees/:id')
  employee(@Param('id', ParseIntPipe) id: number, @Query() { period }: PeriodQuery) {
    this.requireEmployee(id);
    return this.stats.employee(id, period);
  }

  @Patch('employees/:id')
  @HttpCode(204)
  editEmployee(@Param('id', ParseIntPipe) id: number, @Body() body: EditEmployeeDto) {
    this.requireEmployee(id);
    if (body.shift) this.db.setEmployee(id, toShift(body.shift));
    if (body.active !== undefined) this.db.setActive(id, body.active);
  }

  @Delete('employees/:id')
  @HttpCode(204)
  deleteEmployee(@Param('id', ParseIntPipe) id: number) {
    if (!this.db.deleteEmployee(id)) throw new NotFoundException('Сотрудник не найден.');
  }

  // --- клиенты ---
  @Get('clients')
  clients(@Query() { period }: PeriodQuery) {
    const hidden = [...this.db.users().values()].filter((u) => u.ignored).map(({ id, name }) => ({ id, name }));
    return { items: this.stats.clients(period), hidden };
  }

  @Get('clients/:id')
  client(@Param('id', ParseIntPipe) id: number, @Query() { period }: PeriodQuery) {
    const user = this.db.users().get(id);
    if (!user) throw new NotFoundException('Клиент не найден.');
    return { id, name: user.name, username: user.username, ...this.stats.client(id, period) };
  }

  @Patch('clients/:id')
  @HttpCode(204)
  editClient(@Param('id', ParseIntPipe) id: number, @Body() body: EditClientDto) {
    if (!this.db.setIgnored(id, body.ignored)) throw new NotFoundException('Клиент не найден.');
  }

  // --- чаты и история ---
  @Get('chats')
  chats() {
    return this.db.chats();
  }

  @Post('import')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  import(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Выберите файл result.json или zip с ним.');
    try {
      const data = parseExport(file.buffer);
      return { title: data.title, total: data.messages.length, added: this.db.saveExport(data) };
    } catch (e) {
      if (e instanceof ImportFailed) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private requireEmployee(id: number) {
    if (!this.db.employees().has(id)) throw new NotFoundException('Сотрудник не найден.');
  }
}
