import type { Product, ProductInput } from './types/product.ts'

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
    }
  }
}
