// 给路由层的错误：status + 稳定的 code + 给人看的中文短句（前端以 code 为准）。
// 继承 AppError：漏在 handle() 外面时，server.mjs 的 onError 也按同样的形状输出。
export class MediaError extends AppError {}
import { AppError } from '../errors.mjs';
