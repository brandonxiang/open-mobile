import { lazy } from 'react';
import {
  HomeOutlined,
  UnorderedListOutlined,
  TableOutlined,
  DashboardOutlined,
} from '@ant-design/icons';
import { MenuType, DataRouteConfig } from '@/types';

const Home = lazy(() => import('@/pages/Home'));
const TableList = lazy(() => import('@/pages/TableList'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));

export const dataRoutes: DataRouteConfig[] = [
  {
    id: 'home',
    path: '/',
    title: 'Home',
    icon: <HomeOutlined />,
    Component: Home,
  },
  {
    id: 'menu1',
    path: '/menu1',
    title: 'Menu 1',
    icon: <HomeOutlined />,
    Component: Home,
  },
  {
    id: 'menu1-submenu1',
    path: '/menu1/submenu1',
    title: 'Submenu 1',
    icon: <UnorderedListOutlined />,
    Component: Home,
  },
  {
    id: 'menu2',
    path: '/menu2',
    title: 'Menu 2',
    icon: <HomeOutlined />,
    Component: Home,
  },
  {
    id: 'table-list',
    path: '/table-list',
    title: 'Table List',
    icon: <TableOutlined />,
    Component: TableList,
  },
  {
    id: 'dashboard',
    path: '/dashboard',
    title: 'Dashboard',
    icon: <DashboardOutlined />,
    Component: Dashboard,
  },
];

function createMenuItem(route: DataRouteConfig, path = route.path!, title = route.title!) {
  return {
    path,
    title,
    icon: route.icon,
    component: route.Component,
    noMenu: route.noMenu,
    hasPermission: route.hasPermission,
    redirect: route.redirect,
  };
}

export const extractMenuStructure = (routes: DataRouteConfig[]): MenuType[] => {
  const menuMap = new Map<string, MenuType>();

  routes.forEach((route) => {
    if (!route.title) return;

    const pathParts = route.path?.split('/').filter(Boolean) || [];

    if (pathParts.length === 0) {
      menuMap.set(route.path!, createMenuItem(route));
    } else if (pathParts.length === 1) {
      const parentPath = `/${pathParts[0]}`;
      const existing = menuMap.get(parentPath);
      if (!existing) {
        menuMap.set(parentPath, createMenuItem(route, parentPath));
      }
    } else if (pathParts.length === 2) {
      const parentPath = `/${pathParts[0]}`;
      const parent = menuMap.get(parentPath);

      if (parent) {
        if (!parent.subMenu) {
          parent.subMenu = [];
        }
        parent.subMenu.push(createMenuItem(route));
      } else {
        menuMap.set(parentPath, {
          path: parentPath,
          title: pathParts[0],
          icon: <HomeOutlined />,
          subMenu: [createMenuItem(route)],
        });
      }
    }
  });

  return Array.from(menuMap.values());
};
