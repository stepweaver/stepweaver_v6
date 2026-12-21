import { error } from '@sveltejs/kit';
import { getServiceOffer } from '$lib/data/service-offers';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ params }) => {
	const offer = getServiceOffer(params.service);
	if (!offer) error(404, 'Service not found');
	return { offer };
};
