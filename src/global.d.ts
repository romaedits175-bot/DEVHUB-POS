import type { Category } from './types/category.ts'
import type {
  Customer,
  CustomerInput,
  LedgerEntry,
  PaymentInput,
} from './types/customer.ts'
import type { DashboardStats } from './types/dashboard.ts'
import type {
  ExportResult,
  ImportMode,
  ImportPreview,
  ImportProductRow,
  ImportResult,
  SalesExportRange,
} from './types/import.ts'
import type { Product, ProductInput } from './types/product.ts'
import type { Sale, SaleData, SaleDetails, SaleSummary } from './types/sale.ts'
import type { Settings, SettingsInput } from './types/settings.ts'
import type {
  AuthUser,
  ReceiptDetail,
  SyncResult,
  SyncStatus,
  User,
  UserInput,
  VerifyPinResult,
} from './types/user.ts'

export {}

declare global {
  interface Window {
    api: {
      getProducts: () => Promise<Product[]>
      addProduct: (product: ProductInput) => Promise<Product>
      updateProduct: (
        id: number,
        product: ProductInput,
      ) => Promise<Product>
      deleteProduct: (id: number) => Promise<{ ok: boolean }>
      getCategories: () => Promise<Category[]>
      addCategory: (name: string) => Promise<Category>
      deleteCategory: (id: number) => Promise<{ ok: boolean }>
      completeSale: (saleData: SaleData) => Promise<Sale>
      getSales: () => Promise<SaleSummary[]>
      getSaleDetails: (saleId: number) => Promise<SaleDetails | null>
      deleteSale: (saleId: number) => Promise<{ ok: boolean }>
      getDashboardStats: () => Promise<DashboardStats>
      getSettings: () => Promise<Settings>
      updateSettings: (settings: SettingsInput) => Promise<Settings>
      getCustomers: () => Promise<Customer[]>
      addCustomer: (customer: CustomerInput) => Promise<Customer>
      updateCustomer: (
        id: number,
        customer: CustomerInput,
      ) => Promise<Customer>
      deleteCustomer: (id: number) => Promise<{ ok: boolean }>
      getCustomerLedger: (customerId: number) => Promise<LedgerEntry[]>
      receivePayment: (payment: PaymentInput) => Promise<Customer>
      exportProducts: () => Promise<ExportResult>
      exportSales: (range?: SalesExportRange) => Promise<ExportResult>
      exportCustomers: () => Promise<ExportResult>
      downloadProductTemplate: () => Promise<ExportResult>
      importProductsPreview: () => Promise<ImportPreview | null>
      importProductsConfirm: (payload: {
        rows: ImportProductRow[]
        mode: ImportMode
      }) => Promise<ImportResult>
      verifyPin: (payload: { pin: string }) => Promise<VerifyPinResult>
      getUsers: () => Promise<User[]>
      addUser: (user: UserInput) => Promise<AuthUser>
      updateUser: (user: {
        id: number
        name: string
        role: string
      }) => Promise<AuthUser>
      changePin: (payload: {
        id: number
        oldPin: string
        newPin: string
      }) => Promise<{ ok: boolean }>
      deleteUser: (id: number) => Promise<{ ok: boolean }>
      resetPin: (payload: {
        id: number
        newPin: string
      }) => Promise<{ ok: boolean }>
      triggerSync: () => Promise<SyncResult>
      pullSync: () => Promise<SyncResult>
      pushSync: () => Promise<SyncResult>
      getSyncStatus: () => Promise<SyncStatus>
      getReceiptDetail: (payload: {
        saleId: number
      }) => Promise<ReceiptDetail | null>
      openExternal: (url: string) => Promise<void>
    }
  }
}
