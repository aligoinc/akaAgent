import type { FindDataMemberSourceSummary, FindDataSource, FindDataSourcesReadRequest, FindDataValueSourceSummary } from './findDataSources'

/** Kênh đọc nguồn data tìm được (V755) của Desktop: tiến trình chính gọi RPC theo phiên Desktop (chỉ đọc). */
export const FIND_DATA_SOURCES_IPC = 'find-data-sources:call'

export type FindDataSourcesDesktopRequest = FindDataSourcesReadRequest

export interface FindDataSourcesMembersData { items: FindDataMemberSourceSummary[]; restricted: boolean }
export interface FindDataSourcesDetailData { sources: FindDataSource[]; restricted: boolean }
export interface FindDataSourcesValuesData { items: FindDataValueSourceSummary[] }

/** `data: null` = DB chưa có V755 (giao diện ẩn cột nguồn, không báo lỗi). */
export type FindDataSourcesIpcResult<T> =
  | { ok: true; data: T | null }
  | { ok: false; code: string | null; message: string }
