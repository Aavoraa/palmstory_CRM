import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App'
import { ToastProvider, Empty } from './ui'
import Dashboard from './pages/Dashboard'
import Orders from './pages/Orders'
import Order from './pages/Order'
import OrderForm from './pages/OrderForm'
import Customers from './pages/Customers'
import Customer from './pages/Customer'
import Settings from './pages/Settings'

const router = createBrowserRouter([
  {
    path: '/', element: <App />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'orders', element: <Orders /> },
      { path: 'orders/new', element: <OrderForm key="new" /> },
      { path: 'orders/:id', element: <Order /> },
      { path: 'orders/:id/edit', element: <OrderForm key="edit" /> },
      { path: 'customers', element: <Customers /> },
      { path: 'customers/:id', element: <Customer /> },
      { path: 'settings', element: <Settings /> },
      { path: '*', element: <Empty title="Page not found"><Link className="link" to="/orders">Go to orders</Link></Empty> },
    ],
  },
])

createRoot(document.getElementById('root')).render(
  <StrictMode><ToastProvider><RouterProvider router={router} /></ToastProvider></StrictMode>,
)
