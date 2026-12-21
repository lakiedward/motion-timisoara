ALTER TABLE public.courses
    ADD CONSTRAINT courses_capacity_nonnegative CHECK (capacity >= 0);
