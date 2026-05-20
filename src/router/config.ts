import { dataRoutes, extractMenuStructure } from './menus';

export const getDataRoutes = () => dataRoutes;

export const getMenusFromDataRoutes = () => extractMenuStructure(dataRoutes);
