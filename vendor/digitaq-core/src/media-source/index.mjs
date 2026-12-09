// media-source：照片视频来源适配器（Emby、Immich）与播放代理（0.7.0 起在 core）。各文件也可单独引用：#digitaq-core/media-source/<文件>.mjs。
// emby.mjs、immich.mjs 都导出 SAMPLE_LIMIT_MAX（同为 100），显式取 Emby 的一份；其余名字无冲突。
export * from './source.mjs';
export * from './util.mjs';
export * from './trickplay.mjs';
export * from './media-error.mjs';
export * from './emby.mjs';
export * from './immich.mjs';
export * from './immich-hls.mjs';
export * from './negotiation.mjs';
export * from './http.mjs';
export * from './playback.mjs';
export { SAMPLE_LIMIT_MAX } from './emby.mjs';
