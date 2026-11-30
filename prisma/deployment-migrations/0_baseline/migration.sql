-- Rekolta deployment baseline
BEGIN;

CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE public.categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(100) NOT NULL,
    description text
);

CREATE TABLE public.favorites (
    restaurant_id uuid NOT NULL,
    product_listing_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE public.fulfilment_arrangements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purchase_request_id uuid NOT NULL,
    method character varying(20) NOT NULL,
    delivery_address character varying(255),
    pickup_point character varying(255),
    preferred_date date NOT NULL,
    status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    preferred_time time(0) without time zone,
    message character varying(500),
    counter_method character varying(20),
    counter_delivery_address character varying(255),
    counter_pickup_point character varying(255),
    counter_preferred_date date,
    counter_preferred_time time(0) without time zone,
    counter_message character varying(500),
    CONSTRAINT counterproposal_required_check CHECK ((((status)::text <> 'COUNTERPROPOSED'::text) OR ((counter_method IS NOT NULL) AND (counter_preferred_date IS NOT NULL)))),
    CONSTRAINT fulfilment_arrangements_method_check CHECK (((method)::text = ANY ((ARRAY['DELIVERY'::character varying, 'PICKUP'::character varying])::text[]))),
    CONSTRAINT fulfilment_arrangements_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'COUNTERPROPOSED'::character varying, 'CONFIRMED'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT fulfilment_counter_method_check CHECK (((counter_method IS NULL) OR ((counter_method)::text = ANY ((ARRAY['PICKUP'::character varying, 'DELIVERY'::character varying])::text[])))),
    CONSTRAINT valid_arrangement_details CHECK (((((method)::text = 'DELIVERY'::text) AND (delivery_address IS NOT NULL) AND (pickup_point IS NULL)) OR (((method)::text = 'PICKUP'::text) AND (pickup_point IS NOT NULL) AND (delivery_address IS NULL)))),
    CONSTRAINT valid_counterproposal_details CHECK ((((counter_method IS NULL) AND (counter_delivery_address IS NULL) AND (counter_pickup_point IS NULL) AND (counter_preferred_date IS NULL) AND (counter_preferred_time IS NULL) AND (counter_message IS NULL)) OR ((counter_method IS NOT NULL) AND (counter_preferred_date IS NOT NULL) AND ((((counter_method)::text = 'DELIVERY'::text) AND (counter_delivery_address IS NOT NULL) AND (counter_pickup_point IS NULL)) OR (((counter_method)::text = 'PICKUP'::text) AND (counter_pickup_point IS NOT NULL) AND (counter_delivery_address IS NULL))))))
);

CREATE TABLE public.producer_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    business_name character varying(200) NOT NULL,
    description text,
    phone character varying(30),
    address character varying(255),
    city character varying(100),
    latitude double precision,
    longitude double precision
);

CREATE TABLE public.product_images (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_listing_id uuid NOT NULL,
    image_url character varying(500) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_cover boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE public.product_listings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    producer_id uuid NOT NULL,
    category_id uuid NOT NULL,
    name character varying(200) NOT NULL,
    description text,
    price numeric(10,2) NOT NULL,
    unit character varying(20) NOT NULL,
    quality character varying(100) NOT NULL,
    available_quantity numeric(10,2) NOT NULL,
    available_from date NOT NULL,
    available_until date NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    is_hidden boolean DEFAULT false NOT NULL,
    CONSTRAINT product_listings_available_quantity_check CHECK ((available_quantity >= (0)::numeric)),
    CONSTRAINT product_listings_price_check CHECK ((price > (0)::numeric)),
    CONSTRAINT valid_availability_period CHECK ((available_until >= available_from))
);

CREATE TABLE public.purchase_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    product_listing_id uuid NOT NULL,
    requested_quantity numeric(10,2) NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    status character varying(20) DEFAULT 'SUBMITTED'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT purchase_requests_requested_quantity_check CHECK ((requested_quantity > (0)::numeric)),
    CONSTRAINT purchase_requests_status_check CHECK (((status)::text = ANY ((ARRAY['SUBMITTED'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'ARRANGED'::character varying, 'COMPLETED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT purchase_requests_unit_price_check CHECK ((unit_price > (0)::numeric))
);

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_listing_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    reason text NOT NULL,
    status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    reviewed_by uuid,
    admin_notes text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT reports_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'RESOLVED'::character varying, 'DISMISSED'::character varying])::text[])))
);

CREATE TABLE public.restaurant_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    restaurant_name character varying(200) NOT NULL,
    phone character varying(30),
    address character varying(255),
    city character varying(100),
    latitude double precision,
    longitude double precision
);

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(255) NOT NULL,
    password_hash character varying(255) NOT NULL,
    role character varying(30) NOT NULL,
    full_name character varying(150) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_blocked boolean DEFAULT false NOT NULL,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['PRODUCER'::character varying, 'RESTAURANT'::character varying, 'ADMIN'::character varying])::text[])))
);

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_name_key UNIQUE (name);

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_pkey PRIMARY KEY (restaurant_id, product_listing_id);

ALTER TABLE ONLY public.fulfilment_arrangements
    ADD CONSTRAINT fulfilment_arrangements_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfilment_arrangements
    ADD CONSTRAINT fulfilment_arrangements_purchase_request_id_key UNIQUE (purchase_request_id);

ALTER TABLE ONLY public.producer_profiles
    ADD CONSTRAINT producer_profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.producer_profiles
    ADD CONSTRAINT producer_profiles_user_id_key UNIQUE (user_id);

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_listings
    ADD CONSTRAINT product_listings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurant_profiles
    ADD CONSTRAINT restaurant_profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.restaurant_profiles
    ADD CONSTRAINT restaurant_profiles_user_id_key UNIQUE (user_id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX product_images_product_listing_id_idx ON public.product_images USING btree (product_listing_id);

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_product_listing_id_fkey FOREIGN KEY (product_listing_id) REFERENCES public.product_listings(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.favorites
    ADD CONSTRAINT favorites_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurant_profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fulfilment_arrangements
    ADD CONSTRAINT fulfilment_arrangements_purchase_request_id_fkey FOREIGN KEY (purchase_request_id) REFERENCES public.purchase_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.producer_profiles
    ADD CONSTRAINT producer_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_listing_id_fkey FOREIGN KEY (product_listing_id) REFERENCES public.product_listings(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE ONLY public.product_listings
    ADD CONSTRAINT product_listings_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);

ALTER TABLE ONLY public.product_listings
    ADD CONSTRAINT product_listings_producer_id_fkey FOREIGN KEY (producer_id) REFERENCES public.producer_profiles(id);

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_product_listing_id_fkey FOREIGN KEY (product_listing_id) REFERENCES public.product_listings(id);

ALTER TABLE ONLY public.purchase_requests
    ADD CONSTRAINT purchase_requests_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurant_profiles(id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_product_listing_id_fkey FOREIGN KEY (product_listing_id) REFERENCES public.product_listings(id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurant_profiles(id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.restaurant_profiles
    ADD CONSTRAINT restaurant_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

COMMIT;
