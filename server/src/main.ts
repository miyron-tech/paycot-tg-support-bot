import { Logger } from '@nestjs/common';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.port, config.host);
new Logger('Dashboard').log(`Дашборд: ${config.dashboardUrl} (слушает ${config.host}:${config.port})`);
if (!config.adminIds.size && !config.adminUsernames.size) new Logger('Bot').warn('ADMIN_IDS и ADMIN_USERNAMES пусты: войти никто не сможет, доступна только команда /id');
