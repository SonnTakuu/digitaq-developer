import { glassesRoutes as coreGlassesRoutes } from '../vendor/digitaq-core/src/glasses/glasses.mjs';
export * from '../vendor/digitaq-core/src/glasses/glasses.mjs';
// 宿主接线：core 版的 product 默认是 Sora，这里补上本产品名，响应不变。
export const glassesRoutes = (deps) => coreGlassesRoutes({ product: 'Digitaq Developer', ...deps });
