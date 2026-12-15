<template>
  <TableSuper v-bind="tableConfig" @init="handleInit">
    <!-- Slotx 语法精准打洞：在操作栏前方插入自定义操作 -->
    <template #table-actionbar:prepend-actions>
      <el-button type="primary" size="small" @click="handleCustomAction">自定义操作</el-button>
    </template>
  </TableSuper>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { TableSuper } from '@proapp/form'

const props = defineProps({
  TCID: {
    type: [String, Number],
    default: 1234
  },
  permissions: {
    type: [Array, Boolean],
    default: true
  }
})

// 模型实例引用
const tableSuperModel = ref<any>(null)

// 模型初始化事件，挂载底层 model 实例
const handleInit = (model: any) => {
  tableSuperModel.value = model
}

// 响应式读取选中行（必须用 computed 包裹，避免丢失响应性）
const checkedRows = computed(() => tableSuperModel.value?.getters?.checked || [])

// 行自定义点击事件
const handleDetail = (row: any) => {
  console.log('查看详情:', row, tableSuperModel.value)
}

const handleCustomAction = () => {
  console.log('选中的行数据:', checkedRows.value)
}

// 聚合配置对象（通过 v-bind 绑定，避免模板堆砌 :prop）
const tableConfig = {
  TCID: props.TCID,
  permissions: props.permissions,

  // 接口改写：统一通过 SERVICES 映射，禁止在按钮中手写 axios/fetch 提交
  SERVICES: {
    QUERY: '/api/form/query'
  },

  // 列表视图定制：快捷开启序号、多选框与操作列
  LIST: {
    index: true, // 开启序号列
    selection: true, // 开启复选框列
    actions: [
      { label: '详情', value: true, event: handleDetail, text: true },
      { label: '编辑', value: 'update', event: 'update', text: true },
      { label: '删除', value: 'delete', style: 'color: #f56c6c', text: true }
    ]
  },

  // 弹窗配置：控制内嵌表单弹窗行为
  DIALOG: {
    width: '800px',
    title() {
      // 这里的 this 指向 TableSuper 实例，严禁改成箭头函数
      if (this.FORM_PROPS?.readonly) return '查看记录'
      return this.KEYS ? '编辑记录' : '新增记录'
    }
  },

  // 弹窗表单配置与钩子透传（直接在 tableConfig 顶层配置 FORM 即可，无需嵌套到 DIALOG.FORM 中）
  FORM: {
    // 字段规格化与联动注入
    afterNormalizeField(field: any) {
      return field
    },
    // 保存提交前业务拦截校验（自定义业务校验统一走 afterValidate）
    afterValidate(valid: boolean, $super: any) {
      return valid
    },
    // 提交入口占位：this 上下文为空，严禁在此编写校验逻辑
    beforeSubmit: async function () {
      return true
    }
  },

  // 数据请求前置钩子：必须返回 axiosConfig
  beforeGetData(axiosConfig: any) {
    // 例如追加全局筛选参数：axiosConfig.data.ds1.status = 'ACTIVE'
    return axiosConfig
  }
}
</script>
