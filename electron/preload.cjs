const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  getProducts: () => ipcRenderer.invoke("get-products"),
  addProduct: (product) => ipcRenderer.invoke("add-product", product),
  updateProduct: (id, product) =>
    ipcRenderer.invoke("update-product", id, product),
  deleteProduct: (id) => ipcRenderer.invoke("delete-product", id),
  getCategories: () => ipcRenderer.invoke("get-categories"),
  addCategory: (name) => ipcRenderer.invoke("add-category", name),
  deleteCategory: (id) => ipcRenderer.invoke("delete-category", id),
  completeSale: (saleData) => ipcRenderer.invoke("complete-sale", saleData),
  getSales: () => ipcRenderer.invoke("get-sales"),
  getSaleDetails: (saleId) => ipcRenderer.invoke("get-sale-details", saleId),
  deleteSale: (saleId) => ipcRenderer.invoke("delete-sale", saleId),
  getDashboardStats: () => ipcRenderer.invoke("get-dashboard-stats"),
  getSettings: () => ipcRenderer.invoke("get-settings"),
  updateSettings: (settings) => ipcRenderer.invoke("update-settings", settings),
  getCustomers: () => ipcRenderer.invoke("get-customers"),
  addCustomer: (customer) => ipcRenderer.invoke("add-customer", customer),
  updateCustomer: (id, customer) =>
    ipcRenderer.invoke("update-customer", id, customer),
  deleteCustomer: (id) => ipcRenderer.invoke("delete-customer", id),
  getCustomerLedger: (customerId) =>
    ipcRenderer.invoke("get-customer-ledger", customerId),
  receivePayment: (payment) => ipcRenderer.invoke("receive-payment", payment),
  exportProducts: () => ipcRenderer.invoke("export-products"),
  exportSales: (range) => ipcRenderer.invoke("export-sales", range),
  exportCustomers: () => ipcRenderer.invoke("export-customers"),
  downloadProductTemplate: () =>
    ipcRenderer.invoke("download-product-template"),
  importProductsPreview: () => ipcRenderer.invoke("import-products-preview"),
  importProductsConfirm: (payload) =>
    ipcRenderer.invoke("import-products-confirm", payload),
  verifyPin: (payload) => ipcRenderer.invoke("verify-pin", payload),
  getUsers: () => ipcRenderer.invoke("get-users"),
  addUser: (user) => ipcRenderer.invoke("add-user", user),
  updateUser: (user) => ipcRenderer.invoke("update-user", user),
  changePin: (payload) => ipcRenderer.invoke("change-pin", payload),
  deleteUser: (id) => ipcRenderer.invoke("delete-user", id),
  resetPin: (payload) => ipcRenderer.invoke("reset-pin", payload),
  triggerSync: () => ipcRenderer.invoke("trigger-sync"),
  pullSync: () => ipcRenderer.invoke("pull-sync"),
  pushSync: () => ipcRenderer.invoke("push-sync"),
  getSyncStatus: () => ipcRenderer.invoke("get-sync-status"),
  getReceiptDetail: (payload) => ipcRenderer.invoke("get-receipt-detail", payload),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
});
