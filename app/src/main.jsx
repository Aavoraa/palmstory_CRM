import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App'
import { ToastProvider, Empty } from './ui'
import Dashboard from './pages/Dashboard'
import Orders from './pages/Orders'
import Order from './pages/Order'
import Invoice, { InvoiceById } from './pages/Invoice'
import InvoiceForm from './pages/InvoiceForm'
import Invoices from './pages/Invoices'
import Quotations from './pages/Quotations'
import Quotation from './pages/Quotation'
import QuotationForm from './pages/QuotationForm'
import OrderForm from './pages/OrderForm'
import Customers from './pages/Customers'
import Customer from './pages/Customer'
import Settings from './pages/Settings'
import Format from './pages/Format'
import Products from './pages/Products'
import Activity from './pages/Activity'

const router = createBrowserRouter([
  {
    path: '/', element: <App />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'orders', element: <Orders /> },
      { path: 'orders/new', element: <OrderForm key="new" /> },
      { path: 'orders/:id', element: <Order /> },
      { path: 'orders/:id/edit', element: <OrderForm key="edit" /> },
      { path: 'orders/:id/invoice', element: <Invoice /> },
      { path: 'invoices', element: <Invoices /> },
      { path: 'invoices/new', element: <InvoiceForm /> },
      { path: 'invoices/:id', element: <InvoiceById /> },
      { path: 'quotations', element: <Quotations /> },
      { path: 'quotations/new', element: <QuotationForm key="new" /> },
      { path: 'quotations/:id', element: <Quotation /> },
      { path: 'quotations/:id/edit', element: <QuotationForm key="edit" /> },
      { path: 'products', element: <Products /> },
      { path: 'customers', element: <Customers /> },
      { path: 'customers/:id', element: <Customer /> },
      { path: 'settings', element: <Settings /> },
      { path: 'format', element: <Format /> },
      { path: 'activity', element: <Activity /> },
      { path: '*', element: <Empty title="Page not found"><Link className="link" to="/orders">Go to orders</Link></Empty> },
    ],
  },
])

createRoot(document.getElementById('root')).render(
  <StrictMode><ToastProvider><RouterProvider router={router} /></ToastProvider></StrictMode>,
)
