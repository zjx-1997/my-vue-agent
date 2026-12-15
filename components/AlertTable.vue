<template>
  <div class="alert-table">
    <!-- 加载状态遮罩：替代 Element UI 的 v-loading -->
    <div v-if="loading" class="alert-table__loading">
      <span class="alert-table__spinner"></span>
      <span class="alert-table__loading-text">{{ loadingText }}</span>
    </div>

    <!-- 空数据提示 -->
    <div v-else-if="!data.length" class="alert-table__empty">
      {{ emptyText }}
    </div>

    <table v-else class="alert-table__body">
      <thead>
        <tr>
          <th v-if="showIndex" class="is-index" :style="{ width: indexWidth }">序号</th>
          <th
            v-for="col in columns"
            :key="col.prop"
            :style="{ width: col.width, minWidth: col.minWidth, textAlign: col.align }"
          >
            {{ col.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, rowIndex) in data"
          :key="getRowKey(row, rowIndex)"
          :class="{ 'is-selected': isSelected(row, rowIndex) }"
          @click="handleRowClick(row, rowIndex)"
        >
          <td v-if="showIndex" class="is-index">{{ rowIndex + 1 }}</td>
          <td
            v-for="col in columns"
            :key="col.prop"
            :style="{ textAlign: col.align }"
          >
            <!-- 支持父级通过插槽自定义单元格内容 -->
            <slot :name="`cell-${col.prop}`" :row="row" :index="rowIndex" :value="row[col.prop]">
              {{ row[col.prop] ?? '—' }}
            </slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

/** 表格列配置 */
interface TableColumn {
  /** 对应数据字段名 */
  prop: string
  /** 表头标题 */
  label: string
  /** 列宽（固定） */
  width?: string
  /** 最小列宽 */
  minWidth?: string
  /** 对齐方式 */
  align?: 'left' | 'center' | 'right'
}

/** 通用行数据结构 */
type TableRow = Record<string, unknown>

const props = withDefaults(
  defineProps<{
    /** 表格列配置 */
    columns: TableColumn[]
    /** 表格数据源 */
    data: TableRow[]
    /** 加载状态 */
    loading?: boolean
    /** 是否显示序号列 */
    showIndex?: boolean
    /** 序号列宽度 */
    indexWidth?: string
    /** 加载提示文案 */
    loadingText?: string
    /** 空数据提示文案 */
    emptyText?: string
    /** 行数据唯一标识字段，缺省时使用行索引 */
    rowKey?: string
    /** 当前选中行（支持 v-model） */
    selectedRow?: TableRow | null
  }>(),
  {
    loading: false,
    showIndex: true,
    indexWidth: '60px',
    loadingText: '数据加载中',
    emptyText: '暂无数据',
    rowKey: '',
    selectedRow: null
  }
)

const emit = defineEmits<{
  /** 行点击事件，替代旧的 props 回调写法 */
  (e: 'row-click', row: TableRow, index: number): void
  /** v-model 选中行更新 */
  (e: 'update:selectedRow', row: TableRow): void
}>()

const selectedKey = computed(() => {
  if (!props.selectedRow) return ''
  return props.rowKey ? props.selectedRow[props.rowKey] : props.selectedRow
})

function getRowKey(row: TableRow, index: number): unknown {
  return props.rowKey ? row[props.rowKey] : index
}

function isSelected(row: TableRow, index: number): boolean {
  if (!props.selectedRow) return false
  return getRowKey(row, index) === selectedKey.value
}

function handleRowClick(row: TableRow, index: number): void {
  emit('update:selectedRow', row)
  emit('row-click', row, index)
}
</script>

<style scoped>
.alert-table {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 160px;
  overflow: auto;
  font-size: 14px;
  color: var(--at-text-color, #d6e4ff);
  background: var(--at-bg, rgba(6, 24, 48, 0.6));
  border: 1px solid var(--at-border-color, rgba(64, 158, 255, 0.25));
  border-radius: 4px;
}

/* 加载遮罩 */
.alert-table__loading {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: var(--at-loading-mask, rgba(0, 0, 0, 0.8));
}

.alert-table__spinner {
  width: 28px;
  height: 28px;
  border: 3px solid rgba(255, 255, 255, 0.2);
  border-top-color: var(--at-primary, #409eff);
  border-radius: 50%;
  animation: at-rotate 0.8s linear infinite;
}

.alert-table__loading-text {
  font-size: 13px;
  color: var(--at-loading-text, #c0d4f0);
}

@keyframes at-rotate {
  to {
    transform: rotate(360deg);
  }
}

/* 空数据 */
.alert-table__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 160px;
  color: var(--at-empty-color, #7f94b3);
  font-size: 13px;
}

/* 表格本体 */
.alert-table__body {
  width: 100%;
  border-collapse: collapse;
  table-layout: auto;
}

.alert-table__body th,
.alert-table__body td {
  padding: 10px 12px;
  white-space: nowrap;
  border-bottom: 1px solid var(--at-border-color, rgba(64, 158, 255, 0.15));
}

.alert-table__body th {
  position: sticky;
  top: 0;
  z-index: 2;
  font-weight: 600;
  color: var(--at-header-text, #9fc5ff);
  text-align: left;
  background: var(--at-header-bg, rgba(20, 52, 96, 0.9));
}

.alert-table__body td.is-index,
.alert-table__body th.is-index {
  text-align: center;
}

.alert-table__body tbody tr {
  cursor: pointer;
  transition: background-color 0.2s ease;
}

.alert-table__body tbody tr:hover {
  background: var(--at-row-hover, rgba(64, 158, 255, 0.15));
}

.alert-table__body tbody tr.is-selected {
  background: var(--at-row-selected, rgba(64, 158, 255, 0.3));
  color: #fff;
}

/* 滚动条美化，贴合暗色大屏风格 */
.alert-table::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

.alert-table::-webkit-scrollbar-thumb {
  background: rgba(64, 158, 255, 0.4);
  border-radius: 3px;
}

.alert-table::-webkit-scrollbar-track {
  background: transparent;
}
</style>
